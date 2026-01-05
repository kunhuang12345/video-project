import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import type pg from "pg";
import { ZodError, z } from "zod";
import type { Config } from "./config.js";
import { postgresOk } from "./db.js";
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

  function requireAdmin(req: { headers: Record<string, unknown> }, reply: { code: (c: number) => any; send: (p: any) => any }): boolean {
    const configured = deps.config.adminKey;
    if (!configured) {
      reply.code(503).send({ error: "ADMIN_NOT_CONFIGURED" });
      return false;
    }

    const header = req.headers["x-admin-key"];
    const provided = typeof header === "string" ? header : Array.isArray(header) ? header[0] : "";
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

  const listVideosQuerySchema = z
    .object({
      limit: z.coerce.number().int().positive().max(200).optional(),
      q: z.string().trim().min(1).max(200).optional()
    })
    .passthrough();

  app.get("/v1/videos", async (req) => {
    const query = listVideosQuerySchema.parse(req.query ?? {});
    const limit = query.limit ?? 50;
    const q = query.q?.trim();

    const params: Array<string | number> = [];
    let where = `WHERE v.status = 'published'`;
    if (q) {
      params.push(`%${q}%`);
      where += ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
    }
    params.push(limit);

    const { rows } = await deps.pool.query<VideoRow>(
      `
        SELECT v.id, v.title, v.description, v.status, v.created_at
        FROM videos v
        ${where}
        ORDER BY v.created_at DESC
        LIMIT $${params.length}
      `,
      params
    );

    const items = rows.map((r) => ({
      videoId: r.id,
      title: r.title,
      description: r.description,
      status: r.status,
      createdAt: r.created_at
    }));

    // Prefer `items` (used by the web app) but keep `videos` as a backwards-compatible alias.
    return { items, videos: items };
  });

  const adminVideosQuerySchema = z
    .object({
      limit: z.coerce.number().int().positive().max(200).optional(),
      status: z.enum(["all", "uploading", "ready", "published"]).optional()
    })
    .passthrough();

  app.get("/v1/admin/videos", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;

    const query = adminVideosQuerySchema.parse(req.query ?? {});
    const limit = query.limit ?? 50;
    const status = query.status ?? "all";

    const params: Array<string | number> = [];
    let where = "";
    if (status !== "all") {
      params.push(status);
      where = `WHERE v.status = $${params.length}`;
    }
    params.push(limit);

    const { rows } = await deps.pool.query<VideoRow>(
      `
        SELECT v.id, v.title, v.description, v.status, v.created_at
        FROM videos v
        ${where}
        ORDER BY v.created_at DESC
        LIMIT $${params.length}
      `,
      params
    );

    const items = rows.map((r) => ({
      videoId: r.id,
      title: r.title,
      description: r.description,
      status: r.status,
      createdAt: r.created_at,
      thumbnailUrl: null as string | null
    }));

    return { items, videos: items };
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

  app.post("/v1/videos", async (req) => {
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
        INSERT INTO videos (id, title, description, status)
        VALUES ($1, $2, $3, 'uploading')
      `,
      [videoId, title, description]
    );

    return { videoId };
  });

  app.post("/v1/videos/:videoId/publish", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;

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
    const { videoId } = videoIdParamsSchema.parse(req.params);

    const { rows } = await deps.pool.query<{ id: string }>(`SELECT id FROM videos WHERE id = $1 LIMIT 1`, [videoId]);
    if (!rows[0]) return reply.code(404).send({ error: "NOT_FOUND" });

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
    const { videoId } = videoIdParamsSchema.parse(req.params);
    const body = z.object({ uploadId: z.string().uuid() }).parse(req.body ?? {});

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
    if (!requireAdmin(req, reply)) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    const { rowCount } = await deps.pool.query(
      `UPDATE videos SET status = 'ready', updated_at = now() WHERE id = $1`,
      [videoId]
    );
    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });

    return { videoId, status: "ready" };
  });

  app.delete("/v1/admin/videos/:videoId", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    const { rowCount } = await deps.pool.query(`DELETE FROM videos WHERE id = $1`, [videoId]);
    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(204).send();
  });

  return app;
}
