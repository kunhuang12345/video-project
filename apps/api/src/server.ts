import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import type pg from "pg";
import { ZodError, z } from "zod";
import { generateSessionToken, hashSessionToken, normalizeEmail, verifyPassword } from "./auth.js";
import type { Config } from "./config.js";
import { decodeCursor, encodeCursor, MAX_LIMIT } from "./cursor.js";
import { postgresOk } from "./db.js";
import { registerPhase7Routes } from "./p7.js";
import type { S3Clients } from "./s3.js";
import { minioOk, objectExists, presignGet, presignPut } from "./s3.js";

export type AppDeps = {
  pool: pg.Pool;
  s3: S3Clients;
  config: Config;
};

const videoIdParamsSchema = z.object({ videoId: z.string().uuid() });

type VideoRow = {
  id: string;
  title: string;
  description: string;
  status: string;
  created_at: Date;
};

type VideoFileRow = {
  bucket: string;
  object_key: string;
  content_type: string | null;
};

type VideoUploadRow = {
  id: string;
  bucket: string;
  object_key: string;
};

export function buildServer(deps: AppDeps) {
  const app = Fastify({ logger: true });

  function readHeader(headers: Record<string, unknown>, name: string): string {
    const v = headers[name] ?? headers[name.toLowerCase()];
    if (typeof v === "string") return v;
    if (Array.isArray(v) && typeof v[0] === "string") return v[0];
    return "";
  }

  function readBearerToken(headers: Record<string, unknown>): string | null {
    const raw = readHeader(headers, "authorization");
    if (!raw) return null;
    const [scheme, token] = raw.split(/\s+/, 2);
    if (!scheme || !token) return null;
    if (scheme.toLowerCase() !== "bearer") return null;
    const trimmed = token.trim();
    return trimmed ? trimmed : null;
  }

  type AuthUser = { userId: string; email: string; isAdmin: boolean; sessionId: string };

  async function authenticate(headers: Record<string, unknown>): Promise<AuthUser | null> {
    const token = readBearerToken(headers);
    if (!token) return null;

    const tokenHash = hashSessionToken(token);
    const { rows } = await deps.pool.query<{
      session_id: string;
      user_id: string;
      email: string;
      is_admin: boolean;
    }>(
      `
        SELECT s.id as session_id, u.id as user_id, u.email, u.is_admin
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > now()
        LIMIT 1
      `,
      [tokenHash]
    );

    const row = rows[0];
    if (!row) return null;
    return { sessionId: row.session_id, userId: row.user_id, email: row.email, isAdmin: row.is_admin };
  }

  async function requireUser(
    headers: Record<string, unknown>,
    reply: { code: (c: number) => any; send: (p: any) => any }
  ): Promise<AuthUser | null> {
    const user = await authenticate(headers);
    if (!user) {
      reply.code(401).send({ error: "UNAUTHORIZED" });
      return null;
    }
    return user;
  }

  async function requireAdmin(
    headers: Record<string, unknown>,
    reply: { code: (c: number) => any; send: (p: any) => any }
  ): Promise<boolean> {
    const user = await authenticate(headers);
    if (user) {
      if (!user.isAdmin) {
        reply.code(403).send({ error: "FORBIDDEN" });
        return false;
      }
      return true;
    }

    if (!deps.config.allowAdminKey) {
      reply.code(401).send({ error: "UNAUTHORIZED" });
      return false;
    }

    const configured = deps.config.adminKey;
    if (!configured) {
      reply.code(503).send({ error: "ADMIN_NOT_CONFIGURED" });
      return false;
    }

    const provided = readHeader(headers, "x-admin-key");
    if (!provided || provided !== configured) {
      reply.code(401).send({ error: "UNAUTHORIZED" });
      return false;
    }

    return true;
  }

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      reply.code(400).send({
        error: "BAD_REQUEST",
        issues: err.issues
      });
      return;
    }

    reply.send(err);
  });

  function badCursor(reply: { code: (c: number) => any; send: (p: any) => any }): void {
    reply.code(400).send({ error: "BAD_CURSOR" });
  }

  async function buildHealth() {
    const [pgOk, s3Ok] = await Promise.all([
      postgresOk(deps.pool),
      minioOk(deps.s3.internal, deps.config.s3BucketVideos)
    ]);
    return {
      ok: pgOk && s3Ok,
      time: new Date().toISOString(),
      postgres: { ok: pgOk },
      minio: { ok: s3Ok }
    };
  }

  app.get("/healthz", async (_req, reply) => {
    const health = await buildHealth();
    if (!health.ok) reply.code(503);
    return health;
  });

  app.get("/health", async (_req, reply) => {
    const health = await buildHealth();
    if (!health.ok) reply.code(503);
    return health;
  });

  const authLoginBodySchema = z.object({
    email: z.string().trim().min(1).max(320),
    password: z.string().min(1).max(1000)
  });

  app.post("/v1/auth/login", async (req, reply) => {
    const body = authLoginBodySchema.parse(req.body ?? {});
    const email = normalizeEmail(body.email);

    const { rows } = await deps.pool.query<{ id: string; password_hash: string }>(
      `SELECT id, password_hash FROM users WHERE email = $1 LIMIT 1`,
      [email]
    );
    const user = rows[0];
    if (!user) return reply.code(401).send({ error: "UNAUTHORIZED" });

    const ok = await verifyPassword(body.password, user.password_hash);
    if (!ok) return reply.code(401).send({ error: "UNAUTHORIZED" });

    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const sessionId = randomUUID();

    await deps.pool.query(
      `
        INSERT INTO sessions (id, user_id, token_hash, expires_at)
        VALUES ($1, $2, $3, now() + ($4 * interval '1 second'))
      `,
      [sessionId, user.id, tokenHash, deps.config.authSessionTtlSeconds]
    );

    return reply.code(200).send({ token });
  });

  app.post("/v1/auth/logout", async (req, reply) => {
    const token = readBearerToken(req.headers as Record<string, unknown>);
    if (!token) return reply.code(200).send({ ok: true });
    const tokenHash = hashSessionToken(token);
    await deps.pool.query(`UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`, [tokenHash]);
    return reply.code(200).send({ ok: true });
  });

  app.get("/v1/auth/me", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;
    return reply.code(200).send({ user: { userId: user.userId, email: user.email, isAdmin: user.isAdmin } });
  });

  registerPhase7Routes(app, deps, {
    requireUser: async (req, reply) => {
      const user = await requireUser(req.headers as Record<string, unknown>, reply);
      if (!user) return null;
      return { userId: user.userId, email: user.email, isAdmin: user.isAdmin };
    },
    requireAdmin: async (req, reply) => {
      const ok = await requireAdmin(req.headers as Record<string, unknown>, reply);
      if (!ok) return null;

      const user = await authenticate(req.headers as Record<string, unknown>);
      if (!user) return { userId: "", email: "", isAdmin: true };
      return { userId: user.userId, email: user.email, isAdmin: user.isAdmin };
    }
  });

  const listVideosQuerySchema = z
    .object({
      limit: z.coerce.number().int().positive().optional(),
      cursor: z.string().min(1).optional(),
      q: z.string().trim().min(1).max(200).optional()
    })
    .passthrough();

  app.get("/v1/videos", async (req, reply) => {
    const query = listVideosQuerySchema.parse(req.query ?? {});
    const q = query.q?.trim();
    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);

    let cursorCreatedAt: string | null = null;
    let cursorId: string | null = null;
    if (query.cursor) {
      const decoded = (() => {
        try {
          return decodeCursor(query.cursor);
        } catch {
          return null;
        }
      })();
      if (!decoded || decoded.t !== "videos_public" || decoded.q !== (q ?? undefined)) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [];
    let where = `WHERE v.status = 'published'`;
    if (q) {
      params.push(`%${q}%`);
      where += ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
    }
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += ` AND (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit);

    const { rows } = await deps.pool.query<VideoRow>(
      `
        SELECT v.id, v.title, v.description, v.status, v.created_at
        FROM videos v
        ${where}
        ORDER BY v.created_at DESC, v.id DESC
        LIMIT $${params.length} + 1
      `,
      params
    );

    const page = rows.slice(0, limit);
    const next = rows.length > limit ? rows[limit] : null;
    const nextCursor = next
      ? encodeCursor({ v: 1, t: "videos_public", createdAt: next.created_at.toISOString(), id: next.id, q: q ?? undefined })
      : null;

    const items = page.map((r) => ({
      videoId: r.id,
      title: r.title,
      description: r.description,
      status: r.status,
      createdAt: r.created_at
    }));

    // Prefer `items` (used by the web app) but keep `videos` as a backwards-compatible alias.
    return { items, videos: items, nextCursor };
  });

  const adminVideosQuerySchema = z
    .object({
      limit: z.coerce.number().int().positive().optional(),
      cursor: z.string().min(1).optional(),
      status: z.enum(["all", "uploading", "ready", "published"]).optional(),
      q: z.string().trim().min(1).max(200).optional()
    })
    .passthrough();

  app.get("/v1/admin/videos", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

    const query = adminVideosQuerySchema.parse(req.query ?? {});
    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
    const status = query.status ?? "all";
    const q = query.q?.trim();

    let cursorCreatedAt: string | null = null;
    let cursorId: string | null = null;
    if (query.cursor) {
      const decoded = (() => {
        try {
          return decodeCursor(query.cursor);
        } catch {
          return null;
        }
      })();
      if (!decoded || decoded.t !== "videos_admin" || decoded.status !== status || decoded.q !== (q ?? undefined)) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [];
    let where = "";
    if (status !== "all") {
      params.push(status);
      where = `WHERE v.status = $${params.length}`;
    }
    if (q) {
      params.push(`%${q}%`);
      where += where
        ? ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`
        : `WHERE (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
    }
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += where
        ? ` AND (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`
        : `WHERE (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit);

    const { rows } = await deps.pool.query<VideoRow>(
      `
        SELECT v.id, v.title, v.description, v.status, v.created_at
        FROM videos v
        ${where}
        ORDER BY v.created_at DESC, v.id DESC
        LIMIT $${params.length} + 1
      `,
      params
    );

    const page = rows.slice(0, limit);
    const next = rows.length > limit ? rows[limit] : null;
    const nextCursor = next
      ? encodeCursor({ v: 1, t: "videos_admin", createdAt: next.created_at.toISOString(), id: next.id, status, q: q ?? undefined })
      : null;

    const items = page.map((r) => ({
      videoId: r.id,
      title: r.title,
      description: r.description,
      status: r.status,
      createdAt: r.created_at,
      thumbnailUrl: null as string | null
    }));

    return { items, videos: items, nextCursor };
  });

  app.get("/v1/videos/:videoId", async (req, reply) => {
    const { videoId } = videoIdParamsSchema.parse(req.params);
    const { rows } = await deps.pool.query<VideoRow>(
      `
        SELECT id, title, description, status, created_at
        FROM videos
        WHERE id = $1
        LIMIT 1
      `,
      [videoId]
    );
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

    return {
      videoId: row.id,
      title: row.title,
      description: row.description,
      status: row.status,
      createdAt: row.created_at
    };
  });

  app.get("/v1/videos/:videoId/playback-url", async (req, reply) => {
    const { videoId } = videoIdParamsSchema.parse(req.params);

    const { rows } = await deps.pool.query<VideoFileRow>(
      `
        SELECT bucket, object_key, content_type
        FROM video_files
        WHERE video_id = $1
        LIMIT 1
      `,
      [videoId]
    );
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: "NO_FILE" });

    const exists = await objectExists(deps.s3.internal, row.bucket, row.object_key);
    if (!exists) return reply.code(409).send({ error: "OBJECT_MISSING" });

    const signed = await presignGet(deps.s3.public, {
      bucket: row.bucket,
      key: row.object_key,
      responseContentType: row.content_type || "video/mp4",
      expiresInSeconds: 60 * 60
    });

    return { url: signed.url, expiresAt: signed.expiresAt };
  });

  app.post("/v1/videos", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const body = z
      .object({
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().trim().max(10_000).optional()
      })
      .parse(req.body ?? {});

    const videoId = randomUUID();
    const title = body.title ?? "Untitled";
    const description = body.description ?? "";

    await deps.pool.query(
      `
        INSERT INTO videos (id, title, description, status, created_by_user_id)
        VALUES ($1, $2, $3, 'uploading', $4)
      `,
      [videoId, title, description, user.userId]
    );

    return { videoId };
  });

  app.post("/v1/videos/:videoId/publish", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);

    const { rows } = await deps.pool.query<{ id: string; status: string }>(
      `
        UPDATE videos
        SET status = 'published', updated_at = now()
        WHERE id = $1
        RETURNING id, status
      `,
      [videoId]
    );
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

    return { videoId: row.id, status: row.status };
  });

  app.post("/v1/videos/:videoId/upload-url", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;
    const { videoId } = videoIdParamsSchema.parse(req.params);

    const { rows } = await deps.pool.query<{ id: string; created_by_user_id: string | null }>(
      `SELECT id, created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
      [videoId]
    );
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });
    if (row.created_by_user_id && row.created_by_user_id !== user.userId) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }

    const uploadId = randomUUID();
    const bucket = deps.config.s3BucketVideos;
    const objectKey = `uploads/${videoId}/${uploadId}.mp4`;

    await deps.pool.query(
      `INSERT INTO video_uploads (id, video_id, bucket, object_key) VALUES ($1, $2, $3, $4)`,
      [uploadId, videoId, bucket, objectKey]
    );

    const signed = await presignPut(deps.s3.public, {
      bucket,
      key: objectKey,
      contentType: "video/mp4",
      expiresInSeconds: 15 * 60
    });

    return {
      uploadId,
      url: signed.url,
      expiresAt: signed.expiresAt,
      bucket,
      objectKey,
      method: "PUT"
    };
  });

  app.post("/v1/videos/:videoId/upload-complete", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;
    const { videoId } = videoIdParamsSchema.parse(req.params);
    const body = z.object({ uploadId: z.string().uuid() }).parse(req.body ?? {});

    const { rows: videoRows } = await deps.pool.query<{ created_by_user_id: string | null }>(
      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
      [videoId]
    );
    const video = videoRows[0];
    if (video?.created_by_user_id && video.created_by_user_id !== user.userId) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }

    const { rows } = await deps.pool.query<VideoUploadRow>(
      `
        SELECT id, bucket, object_key
        FROM video_uploads
        WHERE id = $1 AND video_id = $2
        LIMIT 1
      `,
      [body.uploadId, videoId]
    );
    const upload = rows[0];
    if (!upload) return reply.code(404).send({ error: "UPLOAD_NOT_FOUND" });

    const exists = await objectExists(deps.s3.internal, upload.bucket, upload.object_key);
    if (!exists) return reply.code(409).send({ error: "OBJECT_MISSING" });

    await deps.pool.query(`UPDATE video_uploads SET completed_at = now() WHERE id = $1`, [upload.id]);
    await deps.pool.query(
      `
        INSERT INTO video_files (video_id, bucket, object_key, content_type)
        VALUES ($1, $2, $3, 'video/mp4')
        ON CONFLICT (video_id) DO UPDATE
        SET bucket = EXCLUDED.bucket,
            object_key = EXCLUDED.object_key,
            updated_at = now()
      `,
      [videoId, upload.bucket, upload.object_key]
    );
    await deps.pool.query(`UPDATE videos SET status = 'ready', updated_at = now() WHERE id = $1`, [videoId]);

    return { videoId, status: "ready" };
  });

  app.post("/v1/admin/videos/:videoId/unpublish", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    const { rowCount } = await deps.pool.query(
      `UPDATE videos SET status = 'ready', updated_at = now() WHERE id = $1`,
      [videoId]
    );
    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });

    return { videoId, status: "ready" };
  });

  app.delete("/v1/admin/videos/:videoId", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    const { rowCount } = await deps.pool.query(`DELETE FROM videos WHERE id = $1`, [videoId]);
    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(204).send();
  });

  return app;
}
