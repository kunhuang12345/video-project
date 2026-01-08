import { randomBytes, randomUUID } from "node:crypto";
import Fastify from "fastify";
import type pg from "pg";
import { ZodError, z } from "zod";
import { generateSessionToken, hashPassword, hashSessionToken, normalizeEmail, verifyPassword } from "./auth.js";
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
const userIdParamsSchema = z.object({ userId: z.string().uuid() });

type VideoRow = {
  id: string;
  title: string;
  description: string;
  status: string;
  created_at: Date;
};

type VideoWithThumbRow = VideoRow & {
  thumb_bucket: string | null;
  thumb_object_key: string | null;
  thumb_content_type: string | null;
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
  content_type: string;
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

  async function deleteVideoById(videoId: string): Promise<boolean> {
    const { rowCount } = await deps.pool.query(`DELETE FROM videos WHERE id = $1`, [videoId]);
    return Boolean(rowCount);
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
    return reply.code(200).send({
      userId: user.userId,
      email: user.email,
      isAdmin: user.isAdmin,
      user: { userId: user.userId, email: user.email, isAdmin: user.isAdmin }
    });
  });

  const authRegisterBodySchema = z.object({
    inviteCode: z.string().trim().min(1).max(200),
    email: z.string().trim().min(1).max(320),
    password: z.string().min(8).max(1000)
  });

  app.post("/v1/auth/register", async (req, reply) => {
    const body = authRegisterBodySchema.parse(req.body ?? {});
    const email = normalizeEmail(body.email);

    await deps.pool.query("BEGIN");
    try {
      const invite = await deps.pool.query<{ code: string }>(
        `
          UPDATE invite_codes
          SET used_uses = used_uses + 1, updated_at = now()
          WHERE code = $1
            AND used_uses < max_uses
          RETURNING code
        `,
        [body.inviteCode]
      );
      if (!invite.rows[0]) {
        await deps.pool.query("ROLLBACK");
        return reply.code(400).send({ error: "INVALID_INVITE" });
      }

      const passwordHash = await hashPassword(body.password);
      const userId = randomUUID();
      const inserted = await deps.pool.query<{ id: string }>(
        `
          INSERT INTO users (id, email, password_hash, is_admin)
          VALUES ($1, $2, $3, false)
          ON CONFLICT (email) DO NOTHING
          RETURNING id
        `,
        [userId, email, passwordHash]
      );
      if (!inserted.rows[0]) {
        await deps.pool.query("ROLLBACK");
        return reply.code(409).send({ error: "EMAIL_TAKEN" });
      }

      const token = generateSessionToken();
      const tokenHash = hashSessionToken(token);
      const sessionId = randomUUID();

      await deps.pool.query(
        `
          INSERT INTO sessions (id, user_id, token_hash, expires_at)
          VALUES ($1, $2, $3, now() + ($4 * interval '1 second'))
        `,
        [sessionId, userId, tokenHash, deps.config.authSessionTtlSeconds]
      );

      await deps.pool.query("COMMIT");
      return reply.code(200).send({ userId, token });
    } catch (err) {
      await deps.pool.query("ROLLBACK");
      throw err;
    }
  });

  const authChangePasswordBodySchema = z.object({
    currentPassword: z.string().min(1).max(1000),
    newPassword: z.string().min(8).max(1000)
  });

  app.post("/v1/auth/change-password", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const body = authChangePasswordBodySchema.parse(req.body ?? {});

    const { rows } = await deps.pool.query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id = $1 LIMIT 1`, [
      user.userId
    ]);
    const row = rows[0];
    if (!row) return reply.code(401).send({ error: "UNAUTHORIZED" });

    const ok = await verifyPassword(body.currentPassword, row.password_hash);
    if (!ok) return reply.code(400).send({ error: "INVALID_PASSWORD" });

    const newHash = await hashPassword(body.newPassword);

    await deps.pool.query("BEGIN");
    try {
      await deps.pool.query(`UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2`, [newHash, user.userId]);
      await deps.pool.query(
        `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
        [user.userId, user.sessionId]
      );
      await deps.pool.query("COMMIT");
      return reply.code(200).send({ ok: true });
    } catch (err) {
      await deps.pool.query("ROLLBACK");
      throw err;
    }
  });

  app.get("/v1/profile/me", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { rows } = await deps.pool.query<{
      email: string;
      display_name: string | null;
      avatar_bucket: string | null;
      avatar_object_key: string | null;
      avatar_content_type: string | null;
    }>(
      `SELECT email, display_name, avatar_bucket, avatar_object_key, avatar_content_type FROM users WHERE id = $1 LIMIT 1`,
      [user.userId]
    );
    const row = rows[0];
    if (!row) return reply.code(401).send({ error: "UNAUTHORIZED" });

    let avatarUrl: string | null = null;
    if (row.avatar_bucket && row.avatar_object_key) {
      const signed = await presignGet(deps.s3.public, {
        bucket: row.avatar_bucket,
        key: row.avatar_object_key,
        responseContentType: row.avatar_content_type || "image/jpeg",
        expiresInSeconds: 60 * 60
      });
      avatarUrl = signed.url;
    }

    return reply.code(200).send({
      userId: user.userId,
      email: row.email,
      displayName: row.display_name,
      avatarUrl
    });
  });

  const profilePatchBodySchema = z.object({
    displayName: z.string().trim().max(100).optional()
  });

  app.patch("/v1/profile/me", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const body = profilePatchBodySchema.parse(req.body ?? {});
    const displayName = body.displayName?.trim();

    await deps.pool.query(`UPDATE users SET display_name = $1, updated_at = now() WHERE id = $2`, [
      displayName && displayName.length ? displayName : null,
      user.userId
    ]);

    return reply.code(200).send({ ok: true });
  });

  const avatarUploadUrlBodySchema = z.object({
    contentType: z.string().trim().min(1).max(200)
  });

  function avatarExtForContentType(contentType: string): string {
    if (contentType === "image/jpeg") return ".jpg";
    if (contentType === "image/webp") return ".webp";
    return "";
  }

  const videoUploadUrlBodySchema = z.object({
    contentType: z.string().trim().min(1).max(200).optional()
  });

  function normalizeVideoContentType(raw: string): string | null {
    const contentType = raw.trim().toLowerCase();
    if (!contentType) return null;
    if (!contentType.startsWith("video/")) return null;
    if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(contentType)) return null;
    return contentType;
  }

  function videoExtForContentType(contentType: string): string {
    if (contentType === "video/mp4") return ".mp4";
    if (contentType === "video/webm") return ".webm";
    if (contentType === "video/quicktime") return ".mov";
    if (contentType === "video/x-matroska") return ".mkv";
    if (contentType === "video/x-msvideo") return ".avi";
    if (contentType === "video/x-m4v") return ".m4v";
    return "";
  }

  app.post("/v1/profile/avatar-upload-url", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const body = avatarUploadUrlBodySchema.parse(req.body ?? {});
    const contentType = body.contentType.toLowerCase();
    if (contentType !== "image/jpeg" && contentType !== "image/webp") {
      return reply.code(415).send({ error: "UNSUPPORTED_MEDIA_TYPE" });
    }

    const uploadId = randomUUID();
    const bucket = deps.config.s3BucketAvatars;
    const objectKey = `avatars/${user.userId}/${uploadId}${avatarExtForContentType(contentType)}`;

    await deps.pool.query(`INSERT INTO avatar_uploads (id, user_id, bucket, object_key, content_type) VALUES ($1, $2, $3, $4, $5)`, [
      uploadId,
      user.userId,
      bucket,
      objectKey,
      contentType
    ]);

    const signed = await presignPut(deps.s3.public, {
      bucket,
      key: objectKey,
      contentType,
      expiresInSeconds: 15 * 60
    });

    return reply.code(200).send({ uploadId, url: signed.url, expiresAt: signed.expiresAt });
  });

  app.post("/v1/profile/avatar-upload-complete", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const body = z.object({ uploadId: z.string().uuid() }).parse(req.body ?? {});

    const { rows } = await deps.pool.query<{
      bucket: string;
      object_key: string;
      content_type: string;
      completed_at: Date | null;
    }>(
      `SELECT bucket, object_key, content_type, completed_at FROM avatar_uploads WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [body.uploadId, user.userId]
    );
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

    const exists = await objectExists(deps.s3.internal, row.bucket, row.object_key);
    if (!exists) return reply.code(409).send({ error: "OBJECT_MISSING" });

    await deps.pool.query("BEGIN");
    try {
      await deps.pool.query(`UPDATE avatar_uploads SET completed_at = now() WHERE id = $1 AND completed_at IS NULL`, [body.uploadId]);
      await deps.pool.query(
        `UPDATE users SET avatar_bucket = $1, avatar_object_key = $2, avatar_content_type = $3, updated_at = now() WHERE id = $4`,
        [row.bucket, row.object_key, row.content_type, user.userId]
      );
      await deps.pool.query("COMMIT");
      return reply.code(200).send({ ok: true });
    } catch (err) {
      await deps.pool.query("ROLLBACK");
      throw err;
    }
  });

  function generateInviteCode(): string {
    return randomBytes(9).toString("base64url");
  }

  app.post("/v1/admin/invite-codes", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

    const body = z.object({ maxUses: z.number().int().positive().max(10_000) }).parse(req.body ?? {});

    const inviteCode = generateInviteCode();
    const adminUser = await authenticate(req.headers as Record<string, unknown>);
    await deps.pool.query(`INSERT INTO invite_codes (code, max_uses, created_by_user_id) VALUES ($1, $2, $3)`, [
      inviteCode,
      body.maxUses,
      adminUser?.userId ?? null
    ]);
    return reply.code(200).send({ inviteCode });
  });

  app.get("/v1/admin/invite-codes", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

    const { rows } = await deps.pool.query<{
      code: string;
      max_uses: number;
      used_uses: number;
      created_at: Date;
      updated_at: Date;
    }>(`SELECT code, max_uses, used_uses, created_at, updated_at FROM invite_codes ORDER BY created_at DESC LIMIT 200`);

    const items = rows.map((r) => ({
      inviteCodeId: r.code,
      id: r.code,
      codePrefix: r.code.slice(0, 8),
      maxUses: r.max_uses,
      usedCount: r.used_uses,
      expiresAt: null,
      revokedAt: r.used_uses >= r.max_uses ? r.updated_at.toISOString() : null,
      createdAt: r.created_at.toISOString()
    }));

    return reply.code(200).send({ items, inviteCodes: items });
  });

  const inviteCodeIdParamsSchema = z
    .object({
      inviteCodeId: z.string().trim().min(1).max(200)
    })
    .passthrough();

  app.post("/v1/admin/invite-codes/:inviteCodeId/revoke", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

    const { inviteCodeId } = inviteCodeIdParamsSchema.parse(req.params ?? {});

    const { rowCount } = await deps.pool.query(`UPDATE invite_codes SET max_uses = used_uses, updated_at = now() WHERE code = $1`, [
      inviteCodeId
    ]);
    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(200).send({ ok: true });
  });

  const adminUsersQuerySchema = z
    .object({
      limit: z.coerce.number().int().positive().max(200).optional(),
      q: z.string().trim().min(1).max(200).optional()
    })
    .passthrough();

  app.get("/v1/admin/users", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

    const query = adminUsersQuerySchema.parse(req.query ?? {});
    const limit = query.limit ?? 50;
    const q = query.q?.trim();

    const params: Array<string | number> = [];
    let where = "";
    if (q) {
      params.push(`%${q}%`);
      where = `WHERE email ILIKE $${params.length}`;
    }
    params.push(limit);

    const { rows } = await deps.pool.query<{ id: string; email: string; is_admin: boolean }>(
      `SELECT id, email, is_admin FROM users ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );

    const items = rows.map((r) => ({ userId: r.id, email: r.email, isAdmin: r.is_admin }));
    return reply.code(200).send({ items, users: items });
  });

  app.post("/v1/admin/users/:userId/grant-admin", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;
    const { userId } = userIdParamsSchema.parse(req.params);

    const { rowCount } = await deps.pool.query(`UPDATE users SET is_admin = true, updated_at = now() WHERE id = $1`, [userId]);
    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(200).send({ ok: true });
  });

  app.post("/v1/admin/users/:userId/revoke-admin", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;
    const { userId } = userIdParamsSchema.parse(req.params);

    const { rows } = await deps.pool.query<{ is_admin: boolean }>(`SELECT is_admin FROM users WHERE id = $1 LIMIT 1`, [userId]);
    const target = rows[0];
    if (!target) return reply.code(404).send({ error: "NOT_FOUND" });
    if (!target.is_admin) return reply.code(200).send({ ok: true });

    const countRes = await deps.pool.query<{ c: string }>(`SELECT count(*)::text as c FROM users WHERE is_admin = true`);
    const adminCount = Number(countRes.rows[0]?.c ?? "0");
    if (adminCount <= 1) return reply.code(409).send({ error: "LAST_ADMIN" });

    await deps.pool.query(`UPDATE users SET is_admin = false, updated_at = now() WHERE id = $1`, [userId]);
    return reply.code(200).send({ ok: true });
  });

  const p6ListQuerySchema = z
    .object({
      limit: z.coerce.number().int().positive().max(200).optional()
    })
    .passthrough();

  app.put("/v1/me/watch-later/:videoId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);

    const { rowCount: exists } = await deps.pool.query(`SELECT 1 FROM videos WHERE id = $1 LIMIT 1`, [videoId]);
    if (!exists) return reply.code(404).send({ error: "NOT_FOUND" });

    await deps.pool.query(
      `
        INSERT INTO watch_later (user_id, video_id)
        VALUES ($1, $2)
        ON CONFLICT (user_id, video_id) DO NOTHING
      `,
      [user.userId, videoId]
    );

    return reply.code(200).send({ ok: true });
  });

  app.delete("/v1/me/watch-later/:videoId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    await deps.pool.query(`DELETE FROM watch_later WHERE user_id = $1 AND video_id = $2`, [user.userId, videoId]);
    return reply.code(200).send({ ok: true });
  });

  app.delete("/v1/me/watch-later", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { rowCount } = await deps.pool.query(
      `DELETE FROM watch_later WHERE user_id = $1`,
      [user.userId]
    );
    return reply.code(200).send({ ok: true, deleted: rowCount ?? 0 });
  });

  app.get("/v1/me/watch-later", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const query = p6ListQuerySchema.parse(req.query ?? {});
    const limit = query.limit ?? 50;

    const { rows } = await deps.pool.query<VideoWithThumbRow & { published_at: Date | null }>(
      `
        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at,
               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type
        FROM watch_later wl
        JOIN videos v ON v.id = wl.video_id
        LEFT JOIN video_thumbnails t ON t.video_id = v.id
        WHERE wl.user_id = $1
        ORDER BY wl.created_at DESC
        LIMIT $2
      `,
      [user.userId, limit]
    );

    const items = await Promise.all(
      rows.map(async (r) => {
        let thumbnailUrl: string | null = null;
        if (r.thumb_bucket && r.thumb_object_key) {
          const exists = await objectExists(deps.s3.internal, r.thumb_bucket, r.thumb_object_key);
          if (exists) {
            const signed = await presignGet(deps.s3.public, {
              bucket: r.thumb_bucket,
              key: r.thumb_object_key,
              responseContentType: r.thumb_content_type || "image/jpeg",
              expiresInSeconds: 60 * 60
            });
            thumbnailUrl = signed.url;
          }
        }

        return {
          videoId: r.id,
          title: r.title,
          description: r.description,
          status: r.status,
          createdAt: r.created_at,
          publishedAt: r.published_at,
          thumbnailUrl
        };
      })
    );
    return reply.code(200).send({ items });
  });

  const watchProgressBodySchema = z.object({
    positionSeconds: z.number().int().nonnegative(),
    durationSeconds: z.number().int().positive()
  });

  app.put("/v1/me/watch-progress/:videoId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    const body = watchProgressBodySchema.parse(req.body ?? {});

    const { rowCount: exists } = await deps.pool.query(`SELECT 1 FROM videos WHERE id = $1 LIMIT 1`, [videoId]);
    if (!exists) return reply.code(404).send({ error: "NOT_FOUND" });

    if (body.positionSeconds >= body.durationSeconds) {
      await deps.pool.query(`DELETE FROM watch_progress WHERE user_id = $1 AND video_id = $2`, [user.userId, videoId]);
      return reply.code(200).send({ ok: true });
    }

    await deps.pool.query(
      `
        INSERT INTO watch_progress (user_id, video_id, position_seconds, duration_seconds, updated_at)
        VALUES ($1, $2, $3, $4, now())
        ON CONFLICT (user_id, video_id) DO UPDATE
        SET position_seconds = EXCLUDED.position_seconds,
            duration_seconds = EXCLUDED.duration_seconds,
            updated_at = now()
      `,
      [user.userId, videoId, body.positionSeconds, body.durationSeconds]
    );

    return reply.code(200).send({ ok: true });
  });

  app.get("/v1/me/watch-progress/:videoId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    const { rows } = await deps.pool.query<{ position_seconds: number; duration_seconds: number; updated_at: Date }>(
      `
        SELECT position_seconds, duration_seconds, updated_at
        FROM watch_progress
        WHERE user_id = $1 AND video_id = $2
        LIMIT 1
      `,
      [user.userId, videoId]
    );
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

    return reply.code(200).send({
      videoId,
      positionSeconds: row.position_seconds,
      durationSeconds: row.duration_seconds,
      updatedAt: row.updated_at
    });
  });

  app.get("/v1/me/continue-watching", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const query = p6ListQuerySchema.parse(req.query ?? {});
    const limit = query.limit ?? 50;

    const { rows } = await deps.pool.query<VideoWithThumbRow & { published_at: Date | null; position_seconds: number; duration_seconds: number; updated_at: Date }>(
      `
        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at,
               wp.position_seconds, wp.duration_seconds, wp.updated_at,
               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type
        FROM watch_progress wp
        JOIN videos v ON v.id = wp.video_id
        LEFT JOIN video_thumbnails t ON t.video_id = v.id
        WHERE wp.user_id = $1
        ORDER BY wp.updated_at DESC
        LIMIT $2
      `,
      [user.userId, limit]
    );

    const items = await Promise.all(
      rows.map(async (r) => {
        let thumbnailUrl: string | null = null;
        if (r.thumb_bucket && r.thumb_object_key) {
          const exists = await objectExists(deps.s3.internal, r.thumb_bucket, r.thumb_object_key);
          if (exists) {
            const signed = await presignGet(deps.s3.public, {
              bucket: r.thumb_bucket,
              key: r.thumb_object_key,
              responseContentType: r.thumb_content_type || "image/jpeg",
              expiresInSeconds: 60 * 60
            });
            thumbnailUrl = signed.url;
          }
        }

        return {
          videoId: r.id,
          title: r.title,
          description: r.description,
          status: r.status,
          createdAt: r.created_at,
          publishedAt: r.published_at,
          thumbnailUrl,
          positionSeconds: r.position_seconds,
          durationSeconds: r.duration_seconds,
          updatedAt: r.updated_at
        };
      })
    );
    return reply.code(200).send({ items });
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

  const meVideosQuerySchema = z
    .object({
      limit: z.coerce.number().int().positive().optional(),
      cursor: z.string().min(1).optional(),
      status: z.enum(["all", "uploading", "ready", "published"]).optional(),
      q: z.string().trim().min(1).max(200).optional()
    })
    .passthrough();

  app.get("/v1/me/videos", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const query = meVideosQuerySchema.parse(req.query ?? {});
    const q = query.q?.trim();
    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
    const status = query.status ?? "all";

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
      const cursorStatus =
        decoded && typeof decoded === "object" && "status" in decoded
          ? (decoded as { status?: unknown }).status
          : undefined;
      if (!decoded || decoded.t !== "videos_me" || (cursorStatus ?? "all") !== status || decoded.q !== (q ?? undefined)) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [user.userId];
    let where = `WHERE v.created_by_user_id = $1`;
    if (status !== "all") {
      params.push(status);
      where += ` AND v.status = $${params.length}`;
    }
    if (q) {
      params.push(`%${q}%`);
      where += ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
    }
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += ` AND (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit);

    const { rows } = await deps.pool.query<VideoWithThumbRow>(
      `
        SELECT v.id, v.title, v.description, v.status, v.created_at,
               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type
        FROM videos v
        LEFT JOIN video_thumbnails t ON t.video_id = v.id
        ${where}
        ORDER BY v.created_at DESC, v.id DESC
        LIMIT $${params.length} + 1
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({ v: 1, t: "videos_me", createdAt: last.created_at.toISOString(), id: last.id, status, q: q ?? undefined })
      : null;

    const items = await Promise.all(
      page.map(async (r) => {
        let thumbnailUrl: string | null = null;
        if (r.thumb_bucket && r.thumb_object_key) {
          const exists = await objectExists(deps.s3.internal, r.thumb_bucket, r.thumb_object_key);
          if (exists) {
            const signed = await presignGet(deps.s3.public, {
              bucket: r.thumb_bucket,
              key: r.thumb_object_key,
              responseContentType: r.thumb_content_type || "image/jpeg",
              expiresInSeconds: 60 * 60
            });
            thumbnailUrl = signed.url;
          }
        }

        return {
          videoId: r.id,
          title: r.title,
          description: r.description,
          status: r.status,
          createdAt: r.created_at,
          thumbnailUrl
        };
      })
    );

    return { items, videos: items, nextCursor };
  });

  // P2 (Watch): reverse-lookup group memberships for a video (owner-only; admin override optional).
  app.get("/v1/me/videos/:videoId/groups", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);

    const { rows: videoRows } = await deps.pool.query<{ created_by_user_id: string | null }>(
      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
      [videoId]
    );
    const video = videoRows[0];
    if (!video) return reply.code(404).send({ error: "NOT_FOUND" });

    const ownerUserId = video.created_by_user_id;
    const canRead = user.isAdmin || ownerUserId === user.userId;
    if (!canRead) return reply.code(403).send({ error: "FORBIDDEN" });

    // Always scope results to the video's owner (admin override reads on behalf of owner).
    if (!ownerUserId) return reply.code(200).send({ items: [] });

    const { rows } = await deps.pool.query<{ group_id: string; name: string }>(
      `
        SELECT g.id AS group_id, g.name
        FROM group_videos gv
        JOIN groups g ON g.id = gv.group_id
        WHERE gv.video_id = $1 AND g.owner_user_id = $2
        ORDER BY g.created_at DESC, g.id DESC
      `,
      [videoId, ownerUserId]
    );

    const items = rows.map((r) => ({ groupId: r.group_id, name: r.name }));
    return reply.code(200).send({ items });
  });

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

    const { rows } = await deps.pool.query<VideoWithThumbRow>(
      `
        SELECT v.id, v.title, v.description, v.status, v.created_at,
               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type
        FROM videos v
        LEFT JOIN video_thumbnails t ON t.video_id = v.id
        ${where}
        ORDER BY v.created_at DESC, v.id DESC
        LIMIT $${params.length} + 1
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({ v: 1, t: "videos_public", createdAt: last.created_at.toISOString(), id: last.id, q: q ?? undefined })
      : null;

    const items = await Promise.all(
      page.map(async (r) => {
        let thumbnailUrl: string | null = null;
        if (r.thumb_bucket && r.thumb_object_key) {
          const exists = await objectExists(deps.s3.internal, r.thumb_bucket, r.thumb_object_key);
          if (exists) {
            const signed = await presignGet(deps.s3.public, {
              bucket: r.thumb_bucket,
              key: r.thumb_object_key,
              responseContentType: r.thumb_content_type || "image/jpeg",
              expiresInSeconds: 60 * 60
            });
            thumbnailUrl = signed.url;
          }
        }

        return {
          videoId: r.id,
          title: r.title,
          description: r.description,
          status: r.status,
          createdAt: r.created_at,
          thumbnailUrl
        };
      })
    );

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

    const { rows } = await deps.pool.query<VideoWithThumbRow>(
      `
        SELECT v.id, v.title, v.description, v.status, v.created_at,
               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type
        FROM videos v
        LEFT JOIN video_thumbnails t ON t.video_id = v.id
        ${where}
        ORDER BY v.created_at DESC, v.id DESC
        LIMIT $${params.length} + 1
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({ v: 1, t: "videos_admin", createdAt: last.created_at.toISOString(), id: last.id, status, q: q ?? undefined })
      : null;

    const items = await Promise.all(
      page.map(async (r) => {
        let thumbnailUrl: string | null = null;
        if (r.thumb_bucket && r.thumb_object_key) {
          const exists = await objectExists(deps.s3.internal, r.thumb_bucket, r.thumb_object_key);
          if (exists) {
            const signed = await presignGet(deps.s3.public, {
              bucket: r.thumb_bucket,
              key: r.thumb_object_key,
              responseContentType: r.thumb_content_type || "image/jpeg",
              expiresInSeconds: 60 * 60
            });
            thumbnailUrl = signed.url;
          }
        }

        return {
          videoId: r.id,
          title: r.title,
          description: r.description,
          status: r.status,
          createdAt: r.created_at,
          thumbnailUrl
        };
      })
    );

    return { items, videos: items, nextCursor };
  });

  app.get("/v1/videos/:videoId", async (req, reply) => {
    const { videoId } = videoIdParamsSchema.parse(req.params);
    const { rows } = await deps.pool.query<VideoWithThumbRow>(
      `
        SELECT v.id, v.title, v.description, v.status, v.created_at,
               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type
        FROM videos v
        LEFT JOIN video_thumbnails t ON t.video_id = v.id
        WHERE v.id = $1
        LIMIT 1
      `,
      [videoId]
    );
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

    let thumbnailUrl: string | null = null;
    if (row.thumb_bucket && row.thumb_object_key) {
      const exists = await objectExists(deps.s3.internal, row.thumb_bucket, row.thumb_object_key);
      if (exists) {
        const signed = await presignGet(deps.s3.public, {
          bucket: row.thumb_bucket,
          key: row.thumb_object_key,
          responseContentType: row.thumb_content_type || "image/jpeg",
          expiresInSeconds: 60 * 60
        });
        thumbnailUrl = signed.url;
      }
    }

    return {
      videoId: row.id,
      title: row.title,
      description: row.description,
      status: row.status,
      createdAt: row.created_at,
      thumbnailUrl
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
    const body = videoUploadUrlBodySchema.parse(req.body ?? {});

    const { rows } = await deps.pool.query<{ id: string; created_by_user_id: string | null }>(
      `SELECT id, created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
      [videoId]
    );
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });
    if (row.created_by_user_id && row.created_by_user_id !== user.userId) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }

    const contentType = body.contentType ? normalizeVideoContentType(body.contentType) : "video/mp4";
    if (!contentType) return reply.code(415).send({ error: "UNSUPPORTED_MEDIA_TYPE" });

    const uploadId = randomUUID();
    const bucket = deps.config.s3BucketVideos;
    const objectKey = `uploads/${videoId}/${uploadId}${videoExtForContentType(contentType)}`;

    await deps.pool.query(
      `INSERT INTO video_uploads (id, video_id, bucket, object_key, content_type) VALUES ($1, $2, $3, $4, $5)`,
      [uploadId, videoId, bucket, objectKey, contentType]
    );

    const signed = await presignPut(deps.s3.public, {
      bucket,
      key: objectKey,
      contentType,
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
        SELECT id, bucket, object_key, content_type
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
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (video_id) DO UPDATE
        SET bucket = EXCLUDED.bucket,
            object_key = EXCLUDED.object_key,
            content_type = EXCLUDED.content_type,
            updated_at = now()
      `,
      [videoId, upload.bucket, upload.object_key, upload.content_type]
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

  app.delete("/v1/me/videos/:videoId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    const { rows } = await deps.pool.query<{ created_by_user_id: string | null }>(
      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
      [videoId]
    );
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

    const canDelete = user.isAdmin || row.created_by_user_id === user.userId;
    if (!canDelete) return reply.code(403).send({ error: "FORBIDDEN" });

    const deleted = await deleteVideoById(videoId);
    if (!deleted) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(204).send();
  });

  app.delete("/v1/admin/videos/:videoId", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    const deleted = await deleteVideoById(videoId);
    if (!deleted) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(204).send();
  });

  return app;
}
