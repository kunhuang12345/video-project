import { createPrivateKey, randomBytes, randomUUID, sign as cryptoSign } from "node:crypto";
import https from "node:https";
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
const tagValueSchema = z
  .string()
  .transform((s) => s.trim())
  .refine((s) => s.length >= 1 && s.length <= 24, { message: "TAG_LENGTH" })
  .transform((s) => s.toLowerCase());
const tagParamsSchema = z.object({ tag: tagValueSchema });
const videoTagsPatchBodySchema = z.object({ tags: z.array(tagValueSchema).max(10) });
const meVideoPatchBodySchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).optional(),
  tags: z.array(tagValueSchema).max(10).optional()
});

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

type VideoListRow = VideoWithThumbRow & {
  published_at: Date | null;
  view_count: number;
  like_count: number;
  tags: string[];
  creator_user_id: string | null;
  creator_display_name: string | null;
  creator_avatar_bucket: string | null;
  creator_avatar_object_key: string | null;
  creator_avatar_content_type: string | null;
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

  function pushEnabled(): boolean {
    return Boolean(deps.config.pushVapidPublicKey && deps.config.pushVapidPrivateKey);
  }

  function requirePushEnabled(reply: { code: (c: number) => any; send: (p: any) => any }): boolean {
    if (!pushEnabled()) {
      reply.code(404).send({ error: "NOT_FOUND" });
      return false;
    }
    return true;
  }

  function encodeJwtPart(payload: unknown): string {
    return Buffer.from(JSON.stringify(payload)).toString("base64url");
  }

  function buildVapidJwt(args: { endpoint: string }): string {
    const publicKeyB64Url = deps.config.pushVapidPublicKey;
    const privateKeyB64Url = deps.config.pushVapidPrivateKey;
    if (!publicKeyB64Url || !privateKeyB64Url) throw new Error("push is not configured");

    const publicBytes = Buffer.from(publicKeyB64Url, "base64url");
    if (publicBytes.length !== 65 || publicBytes[0] !== 0x04) throw new Error("Invalid PUSH_VAPID_PUBLIC_KEY (expected 65-byte uncompressed P-256)");

    const x = publicBytes.subarray(1, 33).toString("base64url");
    const y = publicBytes.subarray(33, 65).toString("base64url");

    const privateBytes = Buffer.from(privateKeyB64Url, "base64url");
    if (privateBytes.length !== 32) throw new Error("Invalid PUSH_VAPID_PRIVATE_KEY (expected 32-byte P-256 private key)");
    const d = privateBytes.toString("base64url");

    const key = createPrivateKey({
      key: { kty: "EC", crv: "P-256", x, y, d },
      format: "jwk"
    });

    const endpointUrl = new URL(args.endpoint);
    const aud = endpointUrl.origin;
    const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 12;
    const sub = deps.config.pushSubject ?? "mailto:admin@local";

    const header = encodeJwtPart({ typ: "JWT", alg: "ES256" });
    const payload = encodeJwtPart({ aud, exp, sub });
    const toSign = `${header}.${payload}`;

    const sig = cryptoSign("sha256", Buffer.from(toSign), { key, dsaEncoding: "ieee-p1363" });
    return `${toSign}.${sig.toString("base64url")}`;
  }

  async function insertAdminAuditLog(args: {
    headers: Record<string, unknown>;
    action: string;
    targetType: string;
    targetId?: string | null;
    meta?: unknown;
  }): Promise<void> {
    const actor = await authenticate(args.headers);
    await deps.pool.query(
      `
        INSERT INTO admin_audit_log (id, actor_user_id, action, target_type, target_id, meta_json)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb)
      `,
      [
        randomUUID(),
        actor?.userId ?? null,
        args.action,
        args.targetType,
        args.targetId ?? null,
        args.meta === undefined ? null : JSON.stringify(args.meta)
      ]
    );
  }

  function displayNameOrShortId(displayName: string | null, userId: string | null): string | null {
    const trimmed = displayName?.trim();
    if (trimmed) return trimmed;
    if (!userId) return null;
    const short = userId.split("-", 1)[0];
    return short || userId;
  }

  function dedupeTags(tags: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const tag of tags) {
      if (seen.has(tag)) continue;
      seen.add(tag);
      out.push(tag);
    }
    return out;
  }

  async function buildThumbnailUrl(args: {
    bucket: string | null;
    objectKey: string | null;
    contentType: string | null;
  }): Promise<string | null> {
    if (!args.bucket || !args.objectKey) return null;
    const exists = await objectExists(deps.s3.internal, args.bucket, args.objectKey);
    if (!exists) return null;
    const signed = await presignGet(deps.s3.public, {
      bucket: args.bucket,
      key: args.objectKey,
      responseContentType: args.contentType || "image/jpeg",
      expiresInSeconds: 60 * 60
    });
    return signed.url;
  }

  async function buildAvatarUrl(args: {
    bucket: string | null;
    objectKey: string | null;
    contentType: string | null;
  }): Promise<string | null> {
    if (!args.bucket || !args.objectKey) return null;
    const signed = await presignGet(deps.s3.public, {
      bucket: args.bucket,
      key: args.objectKey,
      responseContentType: args.contentType || "image/jpeg",
      expiresInSeconds: 60 * 60
    });
    return signed.url;
  }

  async function buildBannerUrl(args: {
    bucket: string | null;
    objectKey: string | null;
    contentType: string | null;
  }): Promise<string | null> {
    if (!args.bucket || !args.objectKey) return null;
    const signed = await presignGet(deps.s3.public, {
      bucket: args.bucket,
      key: args.objectKey,
      responseContentType: args.contentType || "image/jpeg",
      expiresInSeconds: 60 * 60
    });
    return signed.url;
  }

  async function buildVideoListItem(r: VideoListRow): Promise<{
    videoId: string;
    title: string;
    description: string;
    status: string;
    createdAt: Date;
    publishedAt: Date | null;
    viewCount: number;
    likeCount: number;
    tags: string[];
    thumbnailUrl: string | null;
    creatorUserId: string | null;
    creatorDisplayName: string | null;
    creatorAvatarUrl: string | null;
  }> {
    const [thumbnailUrl, creatorAvatarUrl] = await Promise.all([
      buildThumbnailUrl({
        bucket: r.thumb_bucket,
        objectKey: r.thumb_object_key,
        contentType: r.thumb_content_type
      }),
      buildAvatarUrl({
        bucket: r.creator_avatar_bucket,
        objectKey: r.creator_avatar_object_key,
        contentType: r.creator_avatar_content_type
      })
    ]);

    return {
      videoId: r.id,
      title: r.title,
      description: r.description,
      status: r.status,
      createdAt: r.created_at,
      publishedAt: r.published_at,
      viewCount: r.view_count,
      likeCount: r.like_count,
      tags: r.tags,
      thumbnailUrl,
      creatorUserId: r.creator_user_id,
      creatorDisplayName: displayNameOrShortId(r.creator_display_name, r.creator_user_id),
      creatorAvatarUrl
    };
  }

  async function likedVideoIdSetForUser(userId: string, videoIds: string[]): Promise<Set<string>> {
    if (!videoIds.length) return new Set();
    const { rows } = await deps.pool.query<{ video_id: string }>(
      `
        SELECT video_id
        FROM video_likes
        WHERE user_id = $1 AND video_id = ANY($2::uuid[])
      `,
      [userId, videoIds]
    );
    return new Set(rows.map((r) => r.video_id));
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
    const historyPaused = await historyPausedForUser(user.userId);
    return reply.code(200).send({
      userId: user.userId,
      email: user.email,
      isAdmin: user.isAdmin,
      historyPaused,
      user: { userId: user.userId, email: user.email, isAdmin: user.isAdmin, historyPaused }
    });
  });

  // Iter-6 (F090): session management (list + revoke)
  app.get("/v1/auth/sessions", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { rows } = await deps.pool.query<{
      id: string;
      created_at: Date;
      expires_at: Date;
      revoked_at: Date | null;
    }>(`SELECT id, created_at, expires_at, revoked_at FROM sessions WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 200`, [
      user.userId
    ]);

    const items = rows.map((r) => ({
      sessionId: r.id,
      id: r.id,
      isCurrent: r.id === user.sessionId,
      createdAt: r.created_at.toISOString(),
      expiresAt: r.expires_at.toISOString(),
      revokedAt: r.revoked_at ? r.revoked_at.toISOString() : null
    }));

    return reply.code(200).send({ items });
  });

  const sessionIdParamsSchema = z.object({ id: z.string().uuid() });

  app.post("/v1/auth/sessions/:id/revoke", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { id } = sessionIdParamsSchema.parse(req.params);

    const { rowCount } = await deps.pool.query(
      `UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [id, user.userId]
    );

    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(204).send();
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
      bio: string | null;
      links_json: unknown | null;
      featured_video_id: string | null;
      featured_playlist_id: string | null;
      avatar_bucket: string | null;
      avatar_object_key: string | null;
      avatar_content_type: string | null;
    }>(
      `SELECT email, display_name, bio, links_json, featured_video_id, featured_playlist_id, avatar_bucket, avatar_object_key, avatar_content_type FROM users WHERE id = $1 LIMIT 1`,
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
	      bio: row.bio,
	      links: Array.isArray(row.links_json) ? row.links_json : [],
	      featuredVideoId: row.featured_video_id,
        featuredPlaylistId: row.featured_playlist_id,
	      avatarUrl
	    });
	  });

	  app.get("/v1/users/:userId", async (req, reply) => {
	    const { userId } = userIdParamsSchema.parse(req.params);
      const viewer = await authenticate(req.headers as Record<string, unknown>);

	    const { rows } = await deps.pool.query<{
	      id: string;
	      display_name: string | null;
	      bio: string | null;
	      links_json: unknown | null;
	      featured_video_id: string | null;
        featured_playlist_id: string | null;
	      avatar_bucket: string | null;
	      avatar_object_key: string | null;
	      avatar_content_type: string | null;
        banner_bucket: string | null;
        banner_object_key: string | null;
        banner_content_type: string | null;
	      published_video_count: number;
        follower_count: number;
	    }>(
	      `
	        SELECT u.id,
	               u.display_name,
	               u.bio,
	               u.links_json,
	               fv.id AS featured_video_id,
                 fp.id AS featured_playlist_id,
	               u.avatar_bucket,
	               u.avatar_object_key,
	               u.avatar_content_type,
                 u.banner_bucket,
                 u.banner_object_key,
                 u.banner_content_type,
	               (SELECT count(*)::int FROM videos v WHERE v.created_by_user_id = u.id AND v.status = 'published' AND v.hidden_at IS NULL) AS published_video_count,
	               (SELECT count(*)::int FROM user_follows f WHERE f.followed_user_id = u.id) AS follower_count
	        FROM users u
	        LEFT JOIN videos fv ON fv.id = u.featured_video_id AND fv.status = 'published' AND fv.hidden_at IS NULL
          LEFT JOIN LATERAL (
            SELECT g.id
            FROM groups g
            WHERE g.id = u.featured_playlist_id
              AND g.hidden_at IS NULL
              AND g.visibility IN ('public', 'unlisted')
              AND EXISTS (
                SELECT 1
                FROM group_videos gv
                JOIN videos v ON v.id = gv.video_id
                WHERE gv.group_id = g.id
                  AND v.status = 'published'
                  AND v.hidden_at IS NULL
              )
            LIMIT 1
          ) fp ON TRUE
	        WHERE u.id = $1
	        LIMIT 1
	      `,
	      [userId]
	    );
	    const row = rows[0];
	    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

	    const avatarUrl = await buildAvatarUrl({
	      bucket: row.avatar_bucket,
	      objectKey: row.avatar_object_key,
	      contentType: row.avatar_content_type
	    });

      const bannerUrl = await buildBannerUrl({
        bucket: row.banner_bucket,
        objectKey: row.banner_object_key,
        contentType: row.banner_content_type
      });

      let followedByMe: boolean | undefined = undefined;
      if (viewer) {
        if (viewer.userId === userId) {
          followedByMe = false;
        } else {
          const { rowCount } = await deps.pool.query(
            `SELECT 1 FROM user_follows WHERE follower_user_id = $1 AND followed_user_id = $2 LIMIT 1`,
            [viewer.userId, userId]
          );
          followedByMe = Boolean(rowCount);
        }
      }

	    return reply.code(200).send({
	      userId: row.id,
	      displayName: displayNameOrShortId(row.display_name, row.id),
	      avatarUrl,
        bannerUrl,
	      publishedVideoCount: row.published_video_count,
        followerCount: row.follower_count,
	      bio: row.bio,
	      links: Array.isArray(row.links_json) ? row.links_json : [],
	      featuredVideoId: row.featured_video_id,
        featuredPlaylistId: row.featured_playlist_id,
        followedByMe
	    });
	  });

    // Iter-5 (F067): creators directory (top creators by follower count)
    const creatorsQuerySchema = z
      .object({
        limit: z.coerce.number().int().positive().optional(),
        cursor: z.string().min(1).optional()
      })
      .passthrough();

    const creatorsCursorSchema = z.object({
      v: z.literal(1),
      t: z.literal("creators"),
      followerCount: z.number().int().nonnegative(),
      publishedVideoCount: z.number().int().nonnegative(),
      userId: z.string().uuid()
    });
    type CreatorsCursorPayload = z.infer<typeof creatorsCursorSchema>;
    function encodeCreatorsCursor(payload: CreatorsCursorPayload): string {
      return Buffer.from(JSON.stringify(payload)).toString("base64url");
    }
    function decodeCreatorsCursor(raw: string): CreatorsCursorPayload {
      const json = Buffer.from(raw, "base64url").toString("utf8");
      return creatorsCursorSchema.parse(JSON.parse(json) as unknown);
    }

    app.get("/v1/creators", async (req, reply) => {
      const query = creatorsQuerySchema.parse(req.query ?? {});
      const limit = Math.min(query.limit ?? 50, MAX_LIMIT);

      let cursorFollowerCount: number | null = null;
      let cursorPublishedVideoCount: number | null = null;
      let cursorUserId: string | null = null;
      if (query.cursor) {
        const decoded = (() => {
          try {
            return decodeCreatorsCursor(query.cursor);
          } catch {
            return null;
          }
        })();
        if (!decoded) {
          badCursor(reply);
          return;
        }
        cursorFollowerCount = decoded.followerCount;
        cursorPublishedVideoCount = decoded.publishedVideoCount;
        cursorUserId = decoded.userId;
      }

      const params: Array<string | number> = [];
      let where = `WHERE pub.published_video_count > 0`;
      if (cursorFollowerCount !== null && cursorPublishedVideoCount !== null && cursorUserId) {
        params.push(cursorFollowerCount, cursorPublishedVideoCount, cursorUserId);
        where += ` AND (fol.follower_count, pub.published_video_count, u.id) < ($1::int, $2::int, $3::uuid)`;
      }
      params.push(limit);

      const { rows } = await deps.pool.query<{
        id: string;
        display_name: string | null;
        avatar_bucket: string | null;
        avatar_object_key: string | null;
        avatar_content_type: string | null;
        follower_count: number;
        published_video_count: number;
      }>(
        `
          SELECT
            u.id,
            u.display_name,
            u.avatar_bucket,
            u.avatar_object_key,
            u.avatar_content_type,
            fol.follower_count::int AS follower_count,
            pub.published_video_count::int AS published_video_count
          FROM users u
          JOIN LATERAL (
            SELECT COUNT(*) AS published_video_count
            FROM videos v
            WHERE v.created_by_user_id = u.id AND v.status = 'published' AND v.hidden_at IS NULL
          ) pub ON TRUE
          JOIN LATERAL (
            SELECT COUNT(*) AS follower_count
            FROM user_follows f
            WHERE f.followed_user_id = u.id
          ) fol ON TRUE
          ${where}
          ORDER BY fol.follower_count DESC, pub.published_video_count DESC, u.id ASC
          LIMIT $${params.length} + 1
        `,
        params
      );

      const page = rows.slice(0, limit);
      const last = rows.length > limit ? page[page.length - 1] : null;
      const nextCursor = last
        ? encodeCreatorsCursor({
            v: 1,
            t: "creators",
            followerCount: last.follower_count,
            publishedVideoCount: last.published_video_count,
            userId: last.id
          })
        : null;

      const items = await Promise.all(
        page.map(async (r) => ({
          userId: r.id,
          displayName: displayNameOrShortId(r.display_name, r.id),
          avatarUrl: await buildAvatarUrl({ bucket: r.avatar_bucket, objectKey: r.avatar_object_key, contentType: r.avatar_content_type }),
          followerCount: r.follower_count,
          publishedVideoCount: r.published_video_count
        }))
      );

      return reply.code(200).send({ items, nextCursor });
    });

	  // Iter-3 (F038): user top-tags aggregation (published-only).
	  app.get("/v1/users/:userId/top-tags", async (req, reply) => {
	    const { userId } = userIdParamsSchema.parse(req.params);
	    const query = z
	      .object({ limit: z.coerce.number().int().positive().optional() })
	      .passthrough()
	      .parse(req.query ?? {});
	    const limit = Math.min(query.limit ?? 8, 50);

	    const { rowCount } = await deps.pool.query(`SELECT 1 FROM users WHERE id = $1 LIMIT 1`, [userId]);
	    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });

	    const { rows } = await deps.pool.query<{ tag: string; published_video_count: number }>(
	      `
	        SELECT vt.tag, COUNT(*)::int AS published_video_count
	        FROM videos v
	        JOIN video_tags vt ON vt.video_id = v.id
	        WHERE v.created_by_user_id = $1 AND v.status = 'published' AND v.hidden_at IS NULL
	        GROUP BY vt.tag
	        ORDER BY published_video_count DESC, vt.tag ASC
	        LIMIT $2
	      `,
	      [userId, limit]
	    );

	    const items = rows.map((r) => ({ tag: r.tag, publishedVideoCount: r.published_video_count }));
	    return reply.code(200).send({ items });
	  });

	  const profileLinkSchema = z.object({
	    label: z.string().trim().min(1).max(50),
	    url: z
	      .string()
	      .trim()
	      .min(1)
	      .max(2000)
	      .refine((raw) => {
	        if (!raw.startsWith("http://") && !raw.startsWith("https://")) return false;
	        try {
	          const parsed = new URL(raw);
	          return parsed.protocol === "http:" || parsed.protocol === "https:";
	        } catch {
	          return false;
	        }
	      }, "INVALID_URL")
	  });

	  const profilePatchBodySchema = z.object({
	    displayName: z.string().trim().max(100).optional(),
	    bio: z.string().trim().max(2000).optional(),
	    links: z.array(profileLinkSchema).max(5).optional(),
	    featuredVideoId: z.string().uuid().nullable().optional(),
      featuredPlaylistId: z.string().uuid().nullable().optional()
	  });

	  app.patch("/v1/profile/me", async (req, reply) => {
	    const user = await requireUser(req.headers as Record<string, unknown>, reply);
	    if (!user) return;

	    const body = profilePatchBodySchema.parse(req.body ?? {});
	    const displayName = body.displayName?.trim();
	    const bio = body.bio?.trim();
	    const links = body.links;
	    const featuredVideoId = body.featuredVideoId;
      const featuredPlaylistId = body.featuredPlaylistId;

	    if (
        displayName === undefined &&
        bio === undefined &&
        links === undefined &&
        featuredVideoId === undefined &&
        featuredPlaylistId === undefined
      ) {
	      return reply.code(400).send({ error: "BAD_REQUEST" });
	    }

	    const sets: string[] = ["updated_at = now()"];
	    const params: Array<string | null> = [user.userId];
	    if (displayName !== undefined) {
	      params.push(displayName && displayName.length ? displayName : null);
	      sets.push(`display_name = $${params.length}::text`);
	    }
	    if (bio !== undefined) {
	      params.push(bio && bio.length ? bio : null);
	      sets.push(`bio = $${params.length}::text`);
	    }
	    if (links !== undefined) {
	      params.push(JSON.stringify(links));
	      sets.push(`links_json = $${params.length}::jsonb`);
	    }
	    if (featuredVideoId !== undefined) {
	      if (featuredVideoId === null) {
	        params.push(null);
	        sets.push(`featured_video_id = $${params.length}::uuid`);
	      } else {
	        const { rows: vRows } = await deps.pool.query<{ created_by_user_id: string | null; status: string; hidden_at: Date | null }>(
	          `SELECT created_by_user_id, status, hidden_at FROM videos WHERE id = $1 LIMIT 1`,
	          [featuredVideoId]
	        );
	        const v = vRows[0];
	        if (!v) return reply.code(404).send({ error: "NOT_FOUND" });
	        if (v.status !== "published" || v.hidden_at) return reply.code(400).send({ error: "BAD_REQUEST" });
	        if (!user.isAdmin && v.created_by_user_id !== user.userId) return reply.code(400).send({ error: "BAD_REQUEST" });

	        params.push(featuredVideoId);
	        sets.push(`featured_video_id = $${params.length}::uuid`);
	      }
	    }
      if (featuredPlaylistId !== undefined) {
        if (featuredPlaylistId === null) {
          params.push(null);
          sets.push(`featured_playlist_id = $${params.length}::uuid`);
        } else {
          const { rows: gRows } = await deps.pool.query<{
            owner_user_id: string;
            visibility: string;
            hidden_at: Date | null;
            has_published: boolean;
          }>(
            `
              SELECT
                g.owner_user_id,
                g.visibility,
                g.hidden_at,
                EXISTS (
                  SELECT 1
                  FROM group_videos gv
                  JOIN videos v ON v.id = gv.video_id
                  WHERE gv.group_id = g.id
                    AND v.status = 'published'
                    AND v.hidden_at IS NULL
                ) AS has_published
              FROM groups g
              WHERE g.id = $1
              LIMIT 1
            `,
            [featuredPlaylistId]
          );
          const g = gRows[0];
          if (!g) return reply.code(404).send({ error: "NOT_FOUND" });
          if (g.owner_user_id !== user.userId) return reply.code(400).send({ error: "BAD_REQUEST" });
          if (g.hidden_at) return reply.code(400).send({ error: "BAD_REQUEST" });
          if (g.visibility !== "public" && g.visibility !== "unlisted") return reply.code(400).send({ error: "BAD_REQUEST" });
          if (!g.has_published) return reply.code(400).send({ error: "BAD_REQUEST" });

          params.push(featuredPlaylistId);
          sets.push(`featured_playlist_id = $${params.length}::uuid`);
        }
      }

	    await deps.pool.query(`UPDATE users SET ${sets.join(", ")} WHERE id = $1`, params);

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

  // Iter-6 (F082): channel banner upload
  app.post("/v1/profile/banner-upload-url", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const body = avatarUploadUrlBodySchema.parse(req.body ?? {});
    const contentType = body.contentType.toLowerCase();
    if (contentType !== "image/jpeg" && contentType !== "image/webp") {
      return reply.code(415).send({ error: "UNSUPPORTED_MEDIA_TYPE" });
    }

    const uploadId = randomUUID();
    const bucket = deps.config.s3BucketAvatars;
    const objectKey = `banners/${user.userId}/${uploadId}${avatarExtForContentType(contentType)}`;

    await deps.pool.query(`INSERT INTO banner_uploads (id, user_id, bucket, object_key, content_type) VALUES ($1, $2, $3, $4, $5)`, [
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

    return reply.code(200).send({
      uploadId,
      url: signed.url,
      expiresAt: signed.expiresAt,
      bucket,
      objectKey,
      method: "PUT"
    });
  });

  app.post("/v1/profile/banner-upload-complete", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const body = z.object({ uploadId: z.string().uuid() }).parse(req.body ?? {});

    const { rows } = await deps.pool.query<{
      bucket: string;
      object_key: string;
      content_type: string;
      completed_at: Date | null;
    }>(
      `SELECT bucket, object_key, content_type, completed_at FROM banner_uploads WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [body.uploadId, user.userId]
    );
    const row = rows[0];
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

    const exists = await objectExists(deps.s3.internal, row.bucket, row.object_key);
    if (!exists) return reply.code(409).send({ error: "OBJECT_MISSING" });

    await deps.pool.query("BEGIN");
    try {
      await deps.pool.query(`UPDATE banner_uploads SET completed_at = now() WHERE id = $1 AND completed_at IS NULL`, [body.uploadId]);
      await deps.pool.query(
        `UPDATE users SET banner_bucket = $1, banner_object_key = $2, banner_content_type = $3, updated_at = now() WHERE id = $4`,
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

	    await insertAdminAuditLog({
	      headers: req.headers as Record<string, unknown>,
	      action: "invite_code.create",
	      targetType: "invite_code",
	      targetId: inviteCode,
	      meta: { maxUses: body.maxUses }
	    });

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

	    await insertAdminAuditLog({
	      headers: req.headers as Record<string, unknown>,
	      action: "invite_code.revoke",
	      targetType: "invite_code",
	      targetId: inviteCodeId
	    });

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

	  const meWatchLaterQuerySchema = z
	    .object({
	      limit: z.coerce.number().int().positive().optional(),
	      cursor: z.string().min(1).optional(),
	      q: z.string().trim().min(1).max(200).optional()
	    })
	    .passthrough();

	  const meContinueWatchingQuerySchema = z
	    .object({
	      limit: z.coerce.number().int().positive().optional(),
	      cursor: z.string().min(1).optional()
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

	    const query = meWatchLaterQuerySchema.parse(req.query ?? {});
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
	      if (!decoded || decoded.t !== "watch_later_me" || decoded.userId !== user.userId || decoded.q !== (q ?? undefined)) {
	        badCursor(reply);
	        return;
	      }
	      cursorCreatedAt = decoded.createdAt;
	      cursorId = decoded.id;
	    }

	    const params: Array<string | number> = [user.userId];
	    let where = `WHERE wl.user_id = $1`;
	    if (q) {
	      params.push(`%${q}%`);
	      where += ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
	    }
	    if (cursorCreatedAt && cursorId) {
	      params.push(cursorCreatedAt, cursorId);
	      where += ` AND (wl.created_at, wl.video_id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
	    }
	    params.push(limit);

	    const { rows } = await deps.pool.query<VideoWithThumbRow & { published_at: Date | null; wl_created_at: Date }>(
	      `
	        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at,
	               wl.created_at AS wl_created_at,
	               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type
	        FROM watch_later wl
	        JOIN videos v ON v.id = wl.video_id
	        LEFT JOIN video_thumbnails t ON t.video_id = v.id
	        ${where}
	        ORDER BY wl.created_at DESC, wl.video_id DESC
	        LIMIT $${params.length} + 1
	      `,
	      params
	    );

	    const page = rows.slice(0, limit);
	    const last = rows.length > limit ? page[page.length - 1] : null;
	    const nextCursor = last
	      ? encodeCursor({
	          v: 1,
	          t: "watch_later_me",
	          createdAt: last.wl_created_at.toISOString(),
	          id: last.id,
	          userId: user.userId,
	          q: q ?? undefined
	        })
	      : null;

	    const items = await Promise.all(
	      page.map(async (r) => {
	        const thumbnailUrl = await buildThumbnailUrl({
	          bucket: r.thumb_bucket,
	          objectKey: r.thumb_object_key,
	          contentType: r.thumb_content_type
	        });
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
	    return reply.code(200).send({ items, nextCursor });
	  });

  // Iter-6 (F076/F077/F078): history list + controls + watched state actions
  const meHistoryQuerySchema = z
    .object({
      limit: z.coerce.number().int().positive().optional(),
      cursor: z.string().min(1).optional(),
      q: z.string().trim().min(1).max(200).optional()
    })
    .passthrough();

  const historyWriteBodySchema = z
    .object({
      watchedAt: z.string().datetime().optional(),
      positionSeconds: z.coerce.number().int().nonnegative().optional()
    })
    .passthrough();

  async function historyPausedForUser(userId: string): Promise<boolean> {
    const { rows } = await deps.pool.query<{ history_paused: boolean }>(
      `SELECT history_paused FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    );
    return Boolean(rows[0]?.history_paused);
  }

  app.get("/v1/me/history", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const query = meHistoryQuerySchema.parse(req.query ?? {});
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
      if (!decoded || decoded.t !== "history_me" || decoded.userId !== user.userId || decoded.q !== (q ?? undefined)) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [user.userId];
    let innerWhere = `WHERE h.user_id = $1`;
    if (q) {
      params.push(`%${q}%`);
      innerWhere += ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
    }

    let outerWhere = "";
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      outerWhere = `WHERE (watched_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit);

    const { rows } = await deps.pool.query<VideoListRow & { watched_at: Date; position_seconds: number | null }>(
      `
        WITH latest AS (
          SELECT DISTINCT ON (h.video_id)
                 v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
                 COALESCE(lc.like_count, 0)::int AS like_count,
                 h.watched_at,
                 h.position_seconds,
                 t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
                 COALESCE(vt.tags, '{}') as tags,
                 u.id as creator_user_id,
                 u.display_name as creator_display_name,
                 u.avatar_bucket as creator_avatar_bucket,
                 u.avatar_object_key as creator_avatar_object_key,
                 u.avatar_content_type as creator_avatar_content_type
          FROM watch_history_events h
          JOIN videos v ON v.id = h.video_id AND v.status = 'published' AND v.hidden_at IS NULL
          LEFT JOIN video_thumbnails t ON t.video_id = v.id
          LEFT JOIN LATERAL (
            SELECT array_agg(tag ORDER BY tag) AS tags
            FROM video_tags vt
            WHERE vt.video_id = v.id
          ) vt ON TRUE
          LEFT JOIN LATERAL (
            SELECT COUNT(*) AS like_count
            FROM video_likes vl
            WHERE vl.video_id = v.id
          ) lc ON TRUE
          LEFT JOIN users u ON u.id = v.created_by_user_id
          ${innerWhere}
          ORDER BY h.video_id, h.watched_at DESC, h.id DESC
        )
        SELECT *
        FROM latest
        ${outerWhere}
        ORDER BY watched_at DESC, id DESC
        LIMIT $${params.length} + 1
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({
          v: 1,
          t: "history_me",
          createdAt: last.watched_at.toISOString(),
          id: last.id,
          q: q ?? undefined,
          userId: user.userId
        })
      : null;

    const items = await Promise.all(
      page.map(async (r) => ({
        video: await buildVideoListItem(r),
        watchedAt: r.watched_at.toISOString(),
        positionSeconds: r.position_seconds ?? undefined
      }))
    );

    return reply.code(200).send({ items, nextCursor });
  });

  app.put("/v1/me/history/pause", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    await deps.pool.query(`UPDATE users SET history_paused = true, updated_at = now() WHERE id = $1`, [user.userId]);
    return reply.code(204).send();
  });

  app.delete("/v1/me/history/pause", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    await deps.pool.query(`UPDATE users SET history_paused = false, updated_at = now() WHERE id = $1`, [user.userId]);
    return reply.code(204).send();
  });

  app.put("/v1/me/history/:videoId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    const body = historyWriteBodySchema.parse(req.body ?? {});

    const { rowCount: exists } = await deps.pool.query(
      `SELECT 1 FROM videos WHERE id = $1 AND status = 'published' AND hidden_at IS NULL LIMIT 1`,
      [videoId]
    );
    if (!exists) return reply.code(404).send({ error: "NOT_FOUND" });

    if (await historyPausedForUser(user.userId)) return reply.code(204).send();

    await deps.pool.query(
      `
        INSERT INTO watch_history_events (id, user_id, video_id, watched_at, position_seconds)
        VALUES ($1, $2, $3, $4::timestamptz, $5)
      `,
      [randomUUID(), user.userId, videoId, body.watchedAt ?? new Date().toISOString(), body.positionSeconds ?? null]
    );

    return reply.code(204).send();
  });

  app.delete("/v1/me/history/:videoId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);
    await deps.pool.query(`DELETE FROM watch_history_events WHERE user_id = $1 AND video_id = $2`, [user.userId, videoId]);
    return reply.code(204).send();
  });

  app.delete("/v1/me/history", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    await deps.pool.query(`DELETE FROM watch_history_events WHERE user_id = $1`, [user.userId]);
    return reply.code(204).send();
  });

  // Iter-5 (F061/F063): likes (video like/unlike + liked list)
  app.put("/v1/me/likes/:videoId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);

    const { rowCount: exists } = await deps.pool.query(
      `SELECT 1 FROM videos WHERE id = $1 AND status = 'published' AND hidden_at IS NULL LIMIT 1`,
      [videoId]
    );
    if (!exists) return reply.code(404).send({ error: "NOT_FOUND" });

    await deps.pool.query(
      `
        INSERT INTO video_likes (user_id, video_id)
        VALUES ($1, $2)
        ON CONFLICT (user_id, video_id) DO NOTHING
      `,
      [user.userId, videoId]
    );

    return reply.code(204).send();
  });

  app.delete("/v1/me/likes/:videoId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { videoId } = videoIdParamsSchema.parse(req.params);

    const { rowCount: exists } = await deps.pool.query(
      `SELECT 1 FROM videos WHERE id = $1 AND status = 'published' AND hidden_at IS NULL LIMIT 1`,
      [videoId]
    );
    if (!exists) return reply.code(404).send({ error: "NOT_FOUND" });

    await deps.pool.query(`DELETE FROM video_likes WHERE user_id = $1 AND video_id = $2`, [user.userId, videoId]);
    return reply.code(204).send();
  });

  const meLikesQuerySchema = z
    .object({
      limit: z.coerce.number().int().positive().optional(),
      cursor: z.string().min(1).optional()
    })
    .passthrough();

  app.get("/v1/me/likes", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const query = meLikesQuerySchema.parse(req.query ?? {});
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
      if (!decoded || decoded.t !== "likes_me" || decoded.userId !== user.userId) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [user.userId];
    let where = `WHERE vl.user_id = $1 AND v.status = 'published' AND v.hidden_at IS NULL`;
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += ` AND (vl.created_at, vl.video_id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit);

    const { rows } = await deps.pool.query<VideoListRow & { liked_at: Date }>(
      `
        SELECT
          v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
          COALESCE(lc.like_count, 0)::int AS like_count,
          t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
          COALESCE(vt.tags, '{}') as tags,
          u.id as creator_user_id,
          u.display_name as creator_display_name,
          u.avatar_bucket as creator_avatar_bucket,
          u.avatar_object_key as creator_avatar_object_key,
          u.avatar_content_type as creator_avatar_content_type,
          vl.created_at AS liked_at
        FROM video_likes vl
        JOIN videos v ON v.id = vl.video_id
        LEFT JOIN video_thumbnails t ON t.video_id = v.id
        LEFT JOIN LATERAL (
          SELECT array_agg(tag ORDER BY tag) AS tags
          FROM video_tags vt
          WHERE vt.video_id = v.id
        ) vt ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS like_count
          FROM video_likes vl2
          WHERE vl2.video_id = v.id
        ) lc ON TRUE
        LEFT JOIN users u ON u.id = v.created_by_user_id
        ${where}
        ORDER BY vl.created_at DESC, vl.video_id DESC
        LIMIT $${params.length} + 1
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({
          v: 1,
          t: "likes_me",
          createdAt: last.liked_at.toISOString(),
          id: last.id,
          userId: user.userId
        })
      : null;

    const baseItems = await Promise.all(page.map((r) => buildVideoListItem(r)));
    const items = baseItems.map((it) => ({ ...it, likedByMe: true }));
    return reply.code(200).send({ items, nextCursor });
  });

  // Iter-5 (F064/F065): following + subscriptions feed
  const meFollowingQuerySchema = z
    .object({
      limit: z.coerce.number().int().positive().optional(),
      cursor: z.string().min(1).optional()
    })
    .passthrough();

  app.put("/v1/me/following/:userId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { userId } = userIdParamsSchema.parse(req.params);
    if (userId === user.userId) return reply.code(400).send({ error: "BAD_REQUEST" });

    const { rowCount: exists } = await deps.pool.query(`SELECT 1 FROM users WHERE id = $1 LIMIT 1`, [userId]);
    if (!exists) return reply.code(404).send({ error: "NOT_FOUND" });

    await deps.pool.query(
      `
        INSERT INTO user_follows (follower_user_id, followed_user_id)
        VALUES ($1, $2)
        ON CONFLICT (follower_user_id, followed_user_id) DO NOTHING
      `,
      [user.userId, userId]
    );

    return reply.code(204).send();
  });

  // Iter-6 (F081): per-creator notify toggle (stores on follow relationship)
  const followingNotifyBodySchema = z.object({ notifyEnabled: z.boolean() });

  app.patch("/v1/me/following/:userId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { userId } = userIdParamsSchema.parse(req.params);
    if (userId === user.userId) return reply.code(400).send({ error: "BAD_REQUEST" });

    const body = followingNotifyBodySchema.parse(req.body ?? {});

    const { rowCount } = await deps.pool.query(
      `
        UPDATE user_follows
        SET notify_enabled = $3
        WHERE follower_user_id = $1
          AND followed_user_id = $2
      `,
      [user.userId, userId, body.notifyEnabled]
    );

    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(200).send({ ok: true });
  });

  app.delete("/v1/me/following/:userId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const { userId } = userIdParamsSchema.parse(req.params);
    if (userId === user.userId) return reply.code(400).send({ error: "BAD_REQUEST" });

    const { rowCount: exists } = await deps.pool.query(`SELECT 1 FROM users WHERE id = $1 LIMIT 1`, [userId]);
    if (!exists) return reply.code(404).send({ error: "NOT_FOUND" });

    await deps.pool.query(`DELETE FROM user_follows WHERE follower_user_id = $1 AND followed_user_id = $2`, [user.userId, userId]);
    return reply.code(204).send();
  });

  app.get("/v1/me/following", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const query = meFollowingQuerySchema.parse(req.query ?? {});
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
      if (!decoded || decoded.t !== "following_me" || decoded.userId !== user.userId) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [user.userId];
    let where = `WHERE f.follower_user_id = $1`;
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += ` AND (f.created_at, f.followed_user_id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit);

    const { rows } = await deps.pool.query<{
      followed_user_id: string;
      display_name: string | null;
      avatar_bucket: string | null;
      avatar_object_key: string | null;
      avatar_content_type: string | null;
      followed_at: Date;
    }>(
      `
        SELECT f.followed_user_id, u.display_name, u.avatar_bucket, u.avatar_object_key, u.avatar_content_type, f.created_at AS followed_at
        FROM user_follows f
        JOIN users u ON u.id = f.followed_user_id
        ${where}
        ORDER BY f.created_at DESC, f.followed_user_id DESC
        LIMIT $${params.length} + 1
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({
          v: 1,
          t: "following_me",
          createdAt: last.followed_at.toISOString(),
          id: last.followed_user_id,
          userId: user.userId
        })
      : null;

    const items = await Promise.all(
      page.map(async (r) => ({
        userId: r.followed_user_id,
        displayName: displayNameOrShortId(r.display_name, r.followed_user_id),
        avatarUrl: await buildAvatarUrl({ bucket: r.avatar_bucket, objectKey: r.avatar_object_key, contentType: r.avatar_content_type }),
        followedAt: r.followed_at.toISOString()
      }))
    );
    return reply.code(200).send({ items, nextCursor });
  });

  app.get("/v1/me/subscriptions", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const query = meFollowingQuerySchema.parse(req.query ?? {});
    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
    const creatorUserId = (() => {
      const raw = (req.query as Record<string, unknown> | undefined)?.creatorUserId;
      if (raw === undefined) return null;
      const parsed = z.string().uuid().safeParse(raw);
      if (!parsed.success) return "__invalid__";
      return parsed.data;
    })();
    if (creatorUserId === "__invalid__") return reply.code(400).send({ error: "BAD_REQUEST" });

    const requestedUnwatched = (() => {
      const raw = (req.query as Record<string, unknown> | undefined)?.unwatched;
      if (raw === undefined) return false;
      const n = z.coerce.number().int().safeParse(raw);
      if (!n.success) return "__invalid__";
      return n.data === 1 ? true : "__invalid__";
    })();
    if (requestedUnwatched === "__invalid__") return reply.code(400).send({ error: "BAD_REQUEST" });

    const paused = await historyPausedForUser(user.userId);
    const unwatched = requestedUnwatched === true && !paused;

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
      const cursorUnwatched =
        decoded && typeof decoded === "object" && "unwatched" in decoded ? (decoded as { unwatched?: unknown }).unwatched : undefined;
      const cursorCreatorUserId =
        decoded && typeof decoded === "object" && "creatorUserId" in decoded
          ? (decoded as { creatorUserId?: unknown }).creatorUserId
          : undefined;
      if (
        !decoded ||
        decoded.t !== "subscriptions_me" ||
        decoded.userId !== user.userId ||
        (cursorUnwatched ?? false) !== requestedUnwatched ||
        (cursorCreatorUserId ?? undefined) !== (creatorUserId ?? undefined)
      ) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [user.userId];
    let where = `WHERE f.follower_user_id = $1 AND v.status = 'published' AND v.hidden_at IS NULL`;
    if (creatorUserId) {
      params.push(creatorUserId);
      where += ` AND f.followed_user_id = $${params.length}::uuid`;
    }
    if (unwatched) {
      where += ` AND NOT EXISTS (SELECT 1 FROM watch_history_events h WHERE h.user_id = $1 AND h.video_id = v.id)`;
    }
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += ` AND (v.published_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit);

		    const { rows } = await deps.pool.query<VideoListRow>(
		      `
					        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
					               COALESCE(lc.like_count, 0)::int AS like_count,
					               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
					               COALESCE(vt.tags, '{}') as tags,
					               u.id as creator_user_id,
               u.display_name as creator_display_name,
               u.avatar_bucket as creator_avatar_bucket,
               u.avatar_object_key as creator_avatar_object_key,
               u.avatar_content_type as creator_avatar_content_type
        FROM user_follows f
        JOIN videos v ON v.created_by_user_id = f.followed_user_id
        LEFT JOIN video_thumbnails t ON t.video_id = v.id
        LEFT JOIN LATERAL (
          SELECT array_agg(tag ORDER BY tag) AS tags
          FROM video_tags vt
          WHERE vt.video_id = v.id
        ) vt ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS like_count
          FROM video_likes vl
          WHERE vl.video_id = v.id
        ) lc ON TRUE
        LEFT JOIN users u ON u.id = v.created_by_user_id
        ${where}
        ORDER BY v.published_at DESC NULLS LAST, v.id DESC
        LIMIT $${params.length} + 1
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({
          v: 1,
          t: "subscriptions_me",
          createdAt: (last.published_at ?? last.created_at).toISOString(),
          id: last.id,
          userId: user.userId,
          unwatched: requestedUnwatched || undefined,
          creatorUserId: creatorUserId ?? undefined
        })
      : null;

    const baseItems = await Promise.all(page.map((r) => buildVideoListItem(r)));
    const ids = baseItems.map((it) => it.videoId);
    const set = await likedVideoIdSetForUser(user.userId, ids);
    const items = baseItems.map((it) => ({ ...it, likedByMe: set.has(it.videoId) }));

    return reply.code(200).send({ items, nextCursor });
  });

  // Iter-6 (F080/F081): notifications (subscription uploads since last seen)
  async function notificationsLastSeenAtForUser(userId: string): Promise<Date> {
    const { rows } = await deps.pool.query<{ notifications_last_seen_at: Date }>(
      `SELECT notifications_last_seen_at FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    );
    return rows[0]?.notifications_last_seen_at ?? new Date(0);
  }

  app.get("/v1/me/notifications", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    const query = meFollowingQuerySchema.parse(req.query ?? {});
    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);

    const lastSeenAt = await notificationsLastSeenAtForUser(user.userId);
    const lastSeenAtIso = lastSeenAt.toISOString();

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
      if (!decoded || decoded.t !== "notifications_me" || decoded.userId !== user.userId || decoded.lastSeenAt !== lastSeenAtIso) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [user.userId, lastSeenAtIso];
    let where = `
      WHERE f.follower_user_id = $1
        AND f.notify_enabled = true
        AND v.status = 'published'
        AND v.hidden_at IS NULL
        AND v.published_at > $2::timestamptz
    `;
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += ` AND (v.published_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit);

		    const { rows } = await deps.pool.query<
		      VideoListRow & { publish_request_status: string; publish_requested_at: Date | null; publish_request_note: string | null }
		    >(
		      `
					        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
					               v.publish_request_status, v.publish_requested_at, v.publish_request_note,
					               COALESCE(lc.like_count, 0)::int AS like_count,
					               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
					               COALESCE(vt.tags, '{}') as tags,
					               u.id as creator_user_id,
               u.display_name as creator_display_name,
               u.avatar_bucket as creator_avatar_bucket,
               u.avatar_object_key as creator_avatar_object_key,
               u.avatar_content_type as creator_avatar_content_type
        FROM user_follows f
        JOIN videos v ON v.created_by_user_id = f.followed_user_id
        LEFT JOIN video_thumbnails t ON t.video_id = v.id
        LEFT JOIN LATERAL (
          SELECT array_agg(tag ORDER BY tag) AS tags
          FROM video_tags vt
          WHERE vt.video_id = v.id
        ) vt ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS like_count
          FROM video_likes vl
          WHERE vl.video_id = v.id
        ) lc ON TRUE
        LEFT JOIN users u ON u.id = v.created_by_user_id
        ${where}
        ORDER BY v.published_at DESC NULLS LAST, v.id DESC
        LIMIT $${params.length} + 1
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({
          v: 1,
          t: "notifications_me",
          createdAt: (last.published_at ?? last.created_at).toISOString(),
          id: last.id,
          userId: user.userId,
          lastSeenAt: lastSeenAtIso
        })
      : null;

    const videos = await Promise.all(page.map((r) => buildVideoListItem(r)));
    const items = page.map((r, idx) => ({
      kind: "new_video" as const,
      video: videos[idx],
      createdAt: (r.published_at ?? r.created_at).toISOString()
    }));

    return reply.code(200).send({ items, nextCursor });
  });

  app.post("/v1/me/notifications/mark-all-seen", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

    await deps.pool.query(`UPDATE users SET notifications_last_seen_at = now(), updated_at = now() WHERE id = $1`, [user.userId]);
    return reply.code(204).send();
  });

  // Iter-10 (F147): push subscriptions (Web Push; safe-by-default).
  app.get("/v1/push/public-key", async (_req, reply) => {
    if (!requirePushEnabled(reply)) return;
    return reply.code(200).send({ publicKey: deps.config.pushVapidPublicKey });
  });

  const pushSubscriptionIdParamsSchema = z.object({ subscriptionId: z.string().uuid() });

  const pushSubscriptionUpsertBodySchema = z
    .object({
      endpoint: z.string().url().min(1).max(4096),
      keys: z
        .object({
          p256dh: z.string().min(1).max(512),
          auth: z.string().min(1).max(512)
        })
        .optional(),
      p256dh: z.string().min(1).max(512).optional(),
      auth: z.string().min(1).max(512).optional(),
      enabled: z.boolean().optional()
    })
    .passthrough();

  app.get("/v1/me/push-subscriptions", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;
    if (!requirePushEnabled(reply)) return;

    const { rows } = await deps.pool.query<{
      id: string;
      endpoint: string;
      enabled: boolean;
      created_at: Date;
      updated_at: Date;
    }>(
      `
        SELECT id, endpoint, enabled, created_at, updated_at
        FROM push_subscriptions
        WHERE user_id = $1
        ORDER BY updated_at DESC, id DESC
        LIMIT 200
      `,
      [user.userId]
    );

    const items = rows.map((r) => ({
      id: r.id,
      endpoint: r.endpoint,
      enabled: r.enabled,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString()
    }));

    return reply.code(200).send({ items });
  });

  app.post("/v1/me/push-subscriptions", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;
    if (!requirePushEnabled(reply)) return;

    const body = pushSubscriptionUpsertBodySchema.parse(req.body ?? {});
    const keys = body.keys ?? null;
    const p256dh = keys?.p256dh ?? body.p256dh ?? null;
    const auth = keys?.auth ?? body.auth ?? null;
    if (!p256dh || !auth) return reply.code(400).send({ error: "BAD_REQUEST" });

    const enabled = body.enabled ?? true;
    const id = randomUUID();
    const { rows } = await deps.pool.query<{ id: string }>(
      `
        INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, enabled, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, now(), now())
        ON CONFLICT (user_id, endpoint) DO UPDATE
        SET p256dh = EXCLUDED.p256dh,
            auth = EXCLUDED.auth,
            enabled = EXCLUDED.enabled,
            updated_at = now()
        RETURNING id
      `,
      [id, user.userId, body.endpoint, p256dh, auth, enabled]
    );

    return reply.code(200).send({ ok: true, id: rows[0]?.id ?? id });
  });

  app.patch("/v1/me/push-subscriptions/:subscriptionId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;
    if (!requirePushEnabled(reply)) return;

    const { subscriptionId } = pushSubscriptionIdParamsSchema.parse(req.params);
    const body = z.object({ enabled: z.boolean() }).parse(req.body ?? {});

    const { rowCount } = await deps.pool.query(
      `
        UPDATE push_subscriptions
        SET enabled = $3, updated_at = now()
        WHERE id = $1 AND user_id = $2
      `,
      [subscriptionId, user.userId, body.enabled]
    );

    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(200).send({ ok: true });
  });

  app.delete("/v1/me/push-subscriptions/:subscriptionId", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;
    if (!requirePushEnabled(reply)) return;

    const { subscriptionId } = pushSubscriptionIdParamsSchema.parse(req.params);
    await deps.pool.query(`DELETE FROM push_subscriptions WHERE id = $1 AND user_id = $2`, [subscriptionId, user.userId]);
    return reply.code(204).send();
  });

  function sendWebPushNoPayload(args: {
    endpoint: string;
    jwt: string;
    publicKeyB64Url: string;
    timeoutMs: number;
  }): Promise<{ status: number }> {
    const url = new URL(args.endpoint);
    if (url.protocol !== "https:") throw new Error("Only https endpoints are supported");

    return new Promise((resolve, reject) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (err: unknown, res?: { status: number }): void => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        if (err) reject(err);
        else resolve(res ?? { status: 0 });
      };

      const req = https.request(
        {
          method: "POST",
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port ? Number(url.port) : undefined,
          path: `${url.pathname}${url.search}`,
          headers: {
            TTL: "60",
            Authorization: `vapid t=${args.jwt}, k=${args.publicKeyB64Url}`,
            "Content-Length": "0"
          }
        },
        (res) => {
          res.resume();
          res.on("error", (err) => finish(err));
          res.on("end", () => finish(null, { status: res.statusCode ?? 0 }));
        }
      );

      timer = setTimeout(() => {
        req.destroy(new Error("push_send_timeout"));
      }, Math.max(1, Math.floor(args.timeoutMs)));

      req.on("error", (err) => finish(err));
      req.end();
    });
  }

  app.post("/v1/me/push-subscriptions/send-test-notification", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;
    if (!requirePushEnabled(reply)) return;

    const body = z.object({ subscriptionId: z.string().uuid().optional() }).parse(req.body ?? {});

    const { rows } = await deps.pool.query<{ id: string; endpoint: string }>(
      `
        SELECT id, endpoint
        FROM push_subscriptions
        WHERE user_id = $1 AND enabled = true
        ${body.subscriptionId ? "AND id = $2" : ""}
        ORDER BY updated_at DESC, id DESC
        LIMIT 50
      `,
      body.subscriptionId ? [user.userId, body.subscriptionId] : [user.userId]
    );

    const jwtByOrigin = new Map<string, string>();
    const publicKeyB64Url = deps.config.pushVapidPublicKey as string;

    let attempted = 0;
    let sent = 0;
    let goneDeleted = 0;
    let failed = 0;

    const timeoutMs = 4_000;
    const maxConcurrency = 8;

    let i = 0;
    const concurrency = Math.min(maxConcurrency, rows.length);
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        for (;;) {
          const row = rows[i++];
          if (!row) break;

          attempted += 1;
          const origin = new URL(row.endpoint).origin;
          let jwt = jwtByOrigin.get(origin) ?? null;
          if (!jwt) {
            jwt = buildVapidJwt({ endpoint: row.endpoint });
            jwtByOrigin.set(origin, jwt);
          }

          try {
            const { status } = await sendWebPushNoPayload({ endpoint: row.endpoint, jwt, publicKeyB64Url, timeoutMs });
            if (status >= 200 && status < 300) {
              sent += 1;
              continue;
            }
            if (status === 404 || status === 410) {
              goneDeleted += 1;
              await deps.pool.query(`DELETE FROM push_subscriptions WHERE id = $1 AND user_id = $2`, [row.id, user.userId]);
              continue;
            }
            failed += 1;
          } catch {
            failed += 1;
          }
        }
      })
    );

    return reply.code(200).send({ ok: true, attempted, sent, failed, goneDeleted });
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

	  app.delete("/v1/me/watch-progress/:videoId", async (req, reply) => {
	    const user = await requireUser(req.headers as Record<string, unknown>, reply);
	    if (!user) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);
	    await deps.pool.query(`DELETE FROM watch_progress WHERE user_id = $1 AND video_id = $2`, [user.userId, videoId]);
	    return reply.code(204).send();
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

	    const query = meContinueWatchingQuerySchema.parse(req.query ?? {});
	    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);

	    let cursorUpdatedAt: string | null = null;
	    let cursorId: string | null = null;
	    if (query.cursor) {
	      const decoded = (() => {
	        try {
	          return decodeCursor(query.cursor);
	        } catch {
	          return null;
	        }
	      })();
	      if (!decoded || decoded.t !== "continue_watching_me" || decoded.userId !== user.userId) {
	        badCursor(reply);
	        return;
	      }
	      cursorUpdatedAt = decoded.createdAt;
	      cursorId = decoded.id;
	    }

	    const params: Array<string | number> = [user.userId];
	    let where = `WHERE wp.user_id = $1`;
	    if (cursorUpdatedAt && cursorId) {
	      params.push(cursorUpdatedAt, cursorId);
	      where += ` AND (wp.updated_at, wp.video_id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
	    }
	    params.push(limit);

	    const { rows } = await deps.pool.query<
	      VideoWithThumbRow & {
	        published_at: Date | null;
	        position_seconds: number;
	        duration_seconds: number;
	        updated_at: Date;
	      }
	    >(
	      `
	        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at,
	               wp.position_seconds, wp.duration_seconds, wp.updated_at,
	               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type
	        FROM watch_progress wp
	        JOIN videos v ON v.id = wp.video_id
	        LEFT JOIN video_thumbnails t ON t.video_id = v.id
	        ${where}
	        ORDER BY wp.updated_at DESC, wp.video_id DESC
	        LIMIT $${params.length} + 1
	      `,
	      params
	    );

	    const page = rows.slice(0, limit);
	    const last = rows.length > limit ? page[page.length - 1] : null;
	    const nextCursor = last
	      ? encodeCursor({
	          v: 1,
	          t: "continue_watching_me",
	          createdAt: last.updated_at.toISOString(),
	          id: last.id,
	          userId: user.userId
	        })
	      : null;

	    const items = await Promise.all(
	      page.map(async (r) => {
	        const thumbnailUrl = await buildThumbnailUrl({
	          bucket: r.thumb_bucket,
	          objectKey: r.thumb_object_key,
	          contentType: r.thumb_content_type
	        });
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
	    return reply.code(200).send({ items, nextCursor });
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
    },
    authenticate: async (req) => {
      const user = await authenticate(req.headers as Record<string, unknown>);
      if (!user) return null;
      return { userId: user.userId, email: user.email, isAdmin: user.isAdmin };
    }
  });

		  const listVideosQuerySchema = z
		    .object({
		      limit: z.coerce.number().int().positive().optional(),
		      cursor: z.string().min(1).optional(),
		      q: z.string().trim().min(1).max(200).optional(),
		      sort: z.enum(["new", "views", "likes"]).optional(),
		      duration: z.enum(["short", "medium", "long"]).optional(),
		      uploaded: z.enum(["today", "week", "month", "year"]).optional(),
		      publishedWithinDays: z.coerce.number().int().positive().max(365).optional()
		    })
		    .passthrough();

	  const tagsIndexQuerySchema = z
	    .object({
	      limit: z.coerce.number().int().positive().optional(),
	      cursor: z.string().min(1).optional(),
	      q: z.string().trim().min(1).max(200).optional(),
	      sort: z.enum(["popular", "az"]).optional()
	    })
	    .passthrough();

	  const tagsCursorSchema = z.object({
	    v: z.literal(1),
	    t: z.literal("tags"),
	    tag: z.string().min(1).max(24),
	    sort: z.enum(["popular", "az"]),
	    publishedVideoCount: z.number().int().nonnegative().optional(),
	    q: z.string().optional()
	  });

	  type TagsCursorPayload = z.infer<typeof tagsCursorSchema>;

	  function encodeTagsCursor(payload: TagsCursorPayload): string {
	    return Buffer.from(JSON.stringify(payload)).toString("base64url");
	  }

	  function decodeTagsCursor(raw: string): TagsCursorPayload {
	    const json = Buffer.from(raw, "base64url").toString("utf8");
	    return tagsCursorSchema.parse(JSON.parse(json) as unknown);
	  }

	  const chaptersItemSchema = z.object({
	    tSeconds: z.coerce.number().int().nonnegative(),
	    title: z.string().trim().min(1).max(80)
	  });

	  const chaptersBodySchema = z.object({
	    items: z.array(chaptersItemSchema).max(100)
	  });

	  const searchSuggestQuerySchema = z
	    .object({
	      q: z.string().trim().min(1).max(200)
	    })
	    .passthrough();

		  const meVideosQuerySchema = z
		    .object({
		      limit: z.coerce.number().int().positive().optional(),
		      cursor: z.string().min(1).optional(),
		      status: z.enum(["all", "uploading", "ready", "published"]).optional(),
		      publishRequestStatus: z
		        .enum(["any", "publish_requested", "unpublish_requested", "rejected"])
		        .optional(),
		      q: z.string().trim().min(1).max(200).optional(),
		      sort: z.enum(["new", "views"]).optional()
		    })
		    .passthrough();

  app.get("/v1/me/videos", async (req, reply) => {
    const user = await requireUser(req.headers as Record<string, unknown>, reply);
    if (!user) return;

	    const query = meVideosQuerySchema.parse(req.query ?? {});
		    const q = query.q?.trim();
		    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
		    const status = query.status ?? "all";
		    const publishRequestStatus = query.publishRequestStatus ?? null;
		    const sort = query.sort ?? "new";

	    let cursorCreatedAt: string | null = null;
	    let cursorId: string | null = null;
	    let cursorViewCount: number | null = null;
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
		      const cursorPublishRequestStatus =
		        decoded && typeof decoded === "object" && "publishRequestStatus" in decoded
		          ? (decoded as { publishRequestStatus?: unknown }).publishRequestStatus
		          : undefined;
		      const cursorSort =
		        decoded && typeof decoded === "object" && "sort" in decoded ? (decoded as { sort?: unknown }).sort : undefined;
		      if (
		        !decoded ||
		        decoded.t !== "videos_me" ||
		        (cursorStatus ?? "all") !== status ||
		        (cursorPublishRequestStatus ?? undefined) !== (publishRequestStatus ?? undefined) ||
		        decoded.q !== (q ?? undefined) ||
		        (cursorSort ?? "new") !== sort
		      ) {
		        badCursor(reply);
		        return;
		      }
	      cursorCreatedAt = decoded.createdAt;
	      cursorId = decoded.id;
	      if (sort === "views") {
	        const raw =
	          decoded && typeof decoded === "object" && "viewCount" in decoded
	            ? (decoded as { viewCount?: unknown }).viewCount
	            : undefined;
	        if (typeof raw !== "number") {
	          badCursor(reply);
	          return;
	        }
	        cursorViewCount = raw;
	      }
	    }

		    const params: Array<string | number> = [user.userId];
		    let where = `WHERE v.created_by_user_id = $1`;
	    if (status !== "all") {
	      params.push(status);
	      where += ` AND v.status = $${params.length}`;
	    }
	    if (publishRequestStatus) {
	      if (publishRequestStatus === "any") {
	        where += ` AND v.publish_request_status <> 'none'`;
	      } else {
	        params.push(publishRequestStatus);
	        where += ` AND v.publish_request_status = $${params.length}::text`;
	      }
	    }
	    if (q) {
	      params.push(`%${q}%`);
	      where += ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
	    }
	    if (cursorCreatedAt && cursorId) {
	      if (sort === "views") {
	        if (cursorViewCount === null) {
	          badCursor(reply);
	          return;
	        }
	        params.push(cursorViewCount, cursorCreatedAt, cursorId);
	        where += ` AND (v.view_count, v.created_at, v.id) < ($${params.length - 2}::int, $${params.length - 1}::timestamptz, $${params.length}::uuid)`;
	      } else {
	        params.push(cursorCreatedAt, cursorId);
	        where += ` AND (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
	      }
	    }
	    params.push(limit);

		    const { rows } = await deps.pool.query<
		      VideoListRow & { publish_request_status: string; publish_requested_at: Date | null; publish_request_note: string | null }
		    >(
		      `
					        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
					               v.publish_request_status, v.publish_requested_at, v.publish_request_note,
					               COALESCE(lc.like_count, 0)::int AS like_count,
					               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
					               COALESCE(vt.tags, '{}') as tags,
					               u.id as creator_user_id,
			               u.display_name as creator_display_name,
			               u.avatar_bucket as creator_avatar_bucket,
			               u.avatar_object_key as creator_avatar_object_key,
			               u.avatar_content_type as creator_avatar_content_type
        FROM videos v
        LEFT JOIN video_thumbnails t ON t.video_id = v.id
	        LEFT JOIN LATERAL (
	          SELECT array_agg(tag ORDER BY tag) AS tags
	          FROM video_tags vt
	          WHERE vt.video_id = v.id
	        ) vt ON TRUE
	        LEFT JOIN LATERAL (
	          SELECT COUNT(*) AS like_count
	          FROM video_likes vl
	          WHERE vl.video_id = v.id
	        ) lc ON TRUE
	        LEFT JOIN users u ON u.id = v.created_by_user_id
	        ${where}
	        ORDER BY ${
	          sort === "views"
	            ? "v.view_count DESC, v.created_at DESC, v.id DESC"
	            : "v.created_at DESC, v.id DESC"
	        }
	        LIMIT $${params.length} + 1
	      `,
	      params
	    );

	    const page = rows.slice(0, limit);
	    const last = rows.length > limit ? page[page.length - 1] : null;
		    const nextCursor = last
		      ? encodeCursor({
		          v: 1,
		          t: "videos_me",
		          createdAt: last.created_at.toISOString(),
		          id: last.id,
		          sort,
		          viewCount: sort === "views" ? last.view_count : undefined,
		          status,
		          publishRequestStatus: publishRequestStatus ?? undefined,
		          q: q ?? undefined
		        })
		      : null;

	    const videoIds = page.map((r) => r.id);
	    const tagsByVideoId = new Map<string, string[]>();
	    if (videoIds.length > 0) {
	      const { rows: tagRows } = await deps.pool.query<{ video_id: string; tags: string[] }>(
	        `
	          SELECT video_id, array_agg(tag ORDER BY tag ASC) AS tags
	          FROM video_tags
	          WHERE video_id = ANY($1::uuid[])
	          GROUP BY video_id
	        `,
	        [videoIds]
	      );
	      for (const row of tagRows) {
	        tagsByVideoId.set(row.video_id, Array.isArray(row.tags) ? row.tags : []);
	      }
	    }
	
		    const baseItems = await Promise.all(page.map((r) => buildVideoListItem(r)));
		    const items = baseItems.map((it, idx) => ({
		      ...it,
		      tags: tagsByVideoId.get(it.videoId) ?? [],
		      publishRequestStatus: page[idx].publish_request_status,
		      publishRequestedAt: page[idx].publish_requested_at,
		      publishRequestNote: page[idx].publish_request_note
		    }));
	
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

	  app.patch("/v1/me/videos/:videoId", async (req, reply) => {
	    const user = await requireUser(req.headers as Record<string, unknown>, reply);
	    if (!user) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);
	    const body = meVideoPatchBodySchema.parse(req.body ?? {});
	    const tags = body.tags ? dedupeTags(body.tags) : null;

	    const { rows } = await deps.pool.query<{ created_by_user_id: string | null }>(
	      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
	      [videoId]
	    );
	    const row = rows[0];
	    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });
	    if (row.created_by_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

	    let outTitle = "";
	    let outDescription = "";
	    let outTags: string[] = [];

	    await deps.pool.query("BEGIN");
	    try {
	      if (tags !== null) {
	        await deps.pool.query(`DELETE FROM video_tags WHERE video_id = $1`, [videoId]);
	        if (tags.length) {
	          await deps.pool.query(`INSERT INTO video_tags (video_id, tag) SELECT $1, unnest($2::text[])`, [videoId, tags]);
	        }
	        outTags = tags;
	      } else {
	        const { rows: tagRows } = await deps.pool.query<{ tag: string }>(
	          `SELECT tag FROM video_tags WHERE video_id = $1 ORDER BY tag ASC`,
	          [videoId]
	        );
	        outTags = tagRows.map((r) => r.tag);
	      }

	      const { rows: updatedRows } = await deps.pool.query<{ title: string; description: string }>(
	        `
	          UPDATE videos
	          SET title = COALESCE($2::text, title),
	              description = COALESCE($3::text, description),
	              updated_at = now()
	          WHERE id = $1
	          RETURNING title, description
	        `,
	        [videoId, body.title ?? null, body.description ?? null]
	      );
	      const updated = updatedRows[0];
	      if (!updated) throw new Error("NOT_FOUND");
	      outTitle = updated.title;
	      outDescription = updated.description;

	      await deps.pool.query("COMMIT");
	    } catch (err) {
	      await deps.pool.query("ROLLBACK");
	      throw err;
	    }

	    return reply.code(200).send({ ok: true, videoId, title: outTitle, description: outDescription, tags: outTags });
	  });

	  // Iter-3 (F033): structured chapters (owner/admin only).
	  app.get("/v1/me/videos/:videoId/chapters", async (req, reply) => {
	    const user = await requireUser(req.headers as Record<string, unknown>, reply);
	    if (!user) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);

	    const { rows: videoRows } = await deps.pool.query<{ created_by_user_id: string | null }>(
	      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
	      [videoId]
	    );
	    const video = videoRows[0];
	    if (!video) return reply.code(404).send({ error: "NOT_FOUND" });
	    if (!user.isAdmin && video.created_by_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

	    const { rows } = await deps.pool.query<{ t_seconds: number; title: string }>(
	      `
	        SELECT t_seconds, title
	        FROM video_chapters
	        WHERE video_id = $1
	        ORDER BY t_seconds ASC
	      `,
	      [videoId]
	    );

	    const items = rows.map((r) => ({ tSeconds: r.t_seconds, title: r.title }));
	    return reply.code(200).send({ items });
	  });

	  app.put("/v1/me/videos/:videoId/chapters", async (req, reply) => {
	    const user = await requireUser(req.headers as Record<string, unknown>, reply);
	    if (!user) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);
	    const body = chaptersBodySchema.parse(req.body ?? {});

	    let prev = -1;
	    for (const it of body.items) {
	      if (it.tSeconds <= prev) return reply.code(400).send({ error: "BAD_REQUEST" });
	      prev = it.tSeconds;
	    }

	    const { rows: videoRows } = await deps.pool.query<{ created_by_user_id: string | null }>(
	      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
	      [videoId]
	    );
	    const video = videoRows[0];
	    if (!video) return reply.code(404).send({ error: "NOT_FOUND" });
	    if (!user.isAdmin && video.created_by_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

	    const tSeconds = body.items.map((it) => it.tSeconds);
	    const titles = body.items.map((it) => it.title);

	    await deps.pool.query("BEGIN");
	    try {
	      await deps.pool.query(`DELETE FROM video_chapters WHERE video_id = $1`, [videoId]);
	      if (body.items.length > 0) {
	        await deps.pool.query(
	          `
	            INSERT INTO video_chapters (video_id, t_seconds, title)
	            SELECT $1, * FROM unnest($2::int[], $3::text[])
	          `,
	          [videoId, tSeconds, titles]
	        );
	      }
	      await deps.pool.query("COMMIT");
	    } catch (err) {
	      await deps.pool.query("ROLLBACK");
	      throw err;
	    }

	    return reply.code(200).send({ ok: true });
	  });

			  app.get("/v1/videos", async (req, reply) => {
			    const query = listVideosQuerySchema.parse(req.query ?? {});
			    const q = query.q?.trim();
			    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
			    const sort = query.sort ?? "new";
			    const viewer = await authenticate(req.headers as Record<string, unknown>);
			    const duration = query.duration ?? null;
			    const uploaded = query.uploaded ?? null;
			    const publishedWithinDays = query.publishedWithinDays ?? null;
          const requestedUnwatched = (() => {
            const raw = (req.query as Record<string, unknown> | undefined)?.unwatched;
            if (raw === undefined) return false;
            const n = z.coerce.number().int().safeParse(raw);
            if (!n.success) return "__invalid__";
            return n.data === 1 ? true : "__invalid__";
          })();
          if (requestedUnwatched === "__invalid__") return reply.code(400).send({ error: "BAD_REQUEST" });
          if (requestedUnwatched === true && !viewer) return reply.code(400).send({ error: "BAD_REQUEST" });
          const paused = viewer ? await historyPausedForUser(viewer.userId) : false;
          const unwatched = requestedUnwatched === true && Boolean(viewer) && !paused;

			    let cursorCreatedAt: string | null = null;
			    let cursorId: string | null = null;
			    let cursorViewCount: number | null = null;
	        let cursorLikeCount: number | null = null;
			    if (query.cursor) {
	      const decoded = (() => {
	        try {
	          return decodeCursor(query.cursor);
	        } catch {
	          return null;
	        }
		      })();
		      const cursorSort =
		        decoded && typeof decoded === "object" && "sort" in decoded ? (decoded as { sort?: unknown }).sort : undefined;
		      const cursorDuration =
		        decoded && typeof decoded === "object" && "duration" in decoded
		          ? (decoded as { duration?: unknown }).duration
		          : undefined;
		      const cursorUploaded =
		        decoded && typeof decoded === "object" && "uploaded" in decoded ? (decoded as { uploaded?: unknown }).uploaded : undefined;
		      const cursorPublishedWithinDays =
		        decoded && typeof decoded === "object" && "publishedWithinDays" in decoded
		          ? (decoded as { publishedWithinDays?: unknown }).publishedWithinDays
		          : undefined;
          const cursorUnwatched =
            decoded && typeof decoded === "object" && "unwatched" in decoded ? (decoded as { unwatched?: unknown }).unwatched : undefined;
		      if (
		        !decoded ||
		        decoded.t !== "videos_public" ||
		        decoded.q !== (q ?? undefined) ||
		        (cursorSort ?? "new") !== sort ||
		        (cursorDuration ?? undefined) !== (duration ?? undefined) ||
		        (cursorUploaded ?? undefined) !== (uploaded ?? undefined) ||
		        (cursorPublishedWithinDays ?? undefined) !== (publishedWithinDays ?? undefined) ||
            (cursorUnwatched ?? false) !== requestedUnwatched
		      ) {
		        badCursor(reply);
		        return;
		      }
		      cursorCreatedAt = decoded.createdAt;
		      cursorId = decoded.id;
	      if (sort === "views") {
	        const raw =
	          decoded && typeof decoded === "object" && "viewCount" in decoded
	            ? (decoded as { viewCount?: unknown }).viewCount
	            : undefined;
	        if (typeof raw !== "number") {
	          badCursor(reply);
	          return;
	        }
	        cursorViewCount = raw;
	      } else if (sort === "likes") {
	        const raw =
	          decoded && typeof decoded === "object" && "likeCount" in decoded
	            ? (decoded as { likeCount?: unknown }).likeCount
	            : undefined;
	        if (typeof raw !== "number") {
	          badCursor(reply);
	          return;
	        }
	        cursorLikeCount = raw;
	      }
	    }

		    const params: Array<string | number> = [];
		    let where = `WHERE v.status = 'published' AND v.hidden_at IS NULL`;
		    if (q) {
		      params.push(`%${q}%`);
		      where += ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
		    }
		    if (publishedWithinDays) {
		      where += ` AND v.published_at IS NOT NULL AND v.published_at >= now() - interval '${publishedWithinDays} days'`;
		    }
		    if (uploaded) {
		      const interval =
		        uploaded === "today"
		          ? "1 day"
		          : uploaded === "week"
		            ? "7 days"
		            : uploaded === "month"
		              ? "30 days"
		              : "365 days";
		      where += ` AND v.created_at >= now() - interval '${interval}'`;
		    }
		    if (duration) {
		      const shortMax = 4 * 60;
		      const mediumMax = 20 * 60;
		      if (duration === "short") {
		        where += ` AND (dur.duration_seconds IS NULL OR dur.duration_seconds < ${shortMax})`;
		      } else if (duration === "medium") {
		        where += ` AND (dur.duration_seconds IS NULL OR (dur.duration_seconds >= ${shortMax} AND dur.duration_seconds <= ${mediumMax}))`;
		      } else {
		        where += ` AND (dur.duration_seconds IS NULL OR dur.duration_seconds > ${mediumMax})`;
		      }
		    }
        if (unwatched && viewer) {
          params.push(viewer.userId);
          where += ` AND NOT EXISTS (SELECT 1 FROM watch_history_events h WHERE h.user_id = $${params.length}::uuid AND h.video_id = v.id)`;
        }
		    if (cursorCreatedAt && cursorId) {
		      if (sort === "views") {
		        if (cursorViewCount === null) {
		          badCursor(reply);
	          return;
	        }
	        params.push(cursorViewCount, cursorCreatedAt, cursorId);
	        where += ` AND (v.view_count, v.created_at, v.id) < ($${params.length - 2}::int, $${params.length - 1}::timestamptz, $${params.length}::uuid)`;
	      } else if (sort === "likes") {
	        if (cursorLikeCount === null) {
	          badCursor(reply);
	          return;
	        }
	        params.push(cursorLikeCount, cursorCreatedAt, cursorId);
	        where += ` AND (COALESCE(lc.like_count, 0)::int, v.published_at, v.id) < ($${params.length - 2}::int, $${params.length - 1}::timestamptz, $${params.length}::uuid)`;
	      } else {
	        params.push(cursorCreatedAt, cursorId);
	        where += ` AND (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
	      }
	    }
	    params.push(limit);

		    const { rows } = await deps.pool.query<VideoListRow>(
		      `
			        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
			               COALESCE(lc.like_count, 0)::int AS like_count,
			               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
			               COALESCE(vt.tags, '{}') as tags,
	               u.id as creator_user_id,
			               u.display_name as creator_display_name,
			               u.avatar_bucket as creator_avatar_bucket,
		               u.avatar_object_key as creator_avatar_object_key,
		               u.avatar_content_type as creator_avatar_content_type
		        FROM videos v
		        LEFT JOIN video_thumbnails t ON t.video_id = v.id
		        LEFT JOIN LATERAL (
		          SELECT array_agg(tag ORDER BY tag) AS tags
		          FROM video_tags vt
		          WHERE vt.video_id = v.id
		        ) vt ON TRUE
			        LEFT JOIN LATERAL (
			          SELECT MAX(wp.duration_seconds)::int AS duration_seconds
			          FROM watch_progress wp
			          WHERE wp.video_id = v.id
			        ) dur ON TRUE
			        LEFT JOIN LATERAL (
			          SELECT COUNT(*) AS like_count
			          FROM video_likes vl
			          WHERE vl.video_id = v.id
			        ) lc ON TRUE
			        LEFT JOIN users u ON u.id = v.created_by_user_id
			        ${where}
			        ORDER BY ${
			          sort === "views"
	            ? "v.view_count DESC, v.created_at DESC, v.id DESC"
	            : sort === "likes"
	              ? "COALESCE(lc.like_count, 0) DESC, v.published_at DESC NULLS LAST, v.id DESC"
	              : "v.created_at DESC, v.id DESC"
	        }
	        LIMIT $${params.length} + 1
	      `,
	      params
	    );

	    const page = rows.slice(0, limit);
	    const last = rows.length > limit ? page[page.length - 1] : null;
		    const nextCursor = last
		      ? encodeCursor({
		          v: 1,
		          t: "videos_public",
		          createdAt: (sort === "likes" ? (last.published_at ?? last.created_at) : last.created_at).toISOString(),
		          id: last.id,
		          sort,
		          viewCount: sort === "views" ? last.view_count : undefined,
              likeCount: sort === "likes" ? last.like_count : undefined,
              unwatched: requestedUnwatched || undefined,
		          q: q ?? undefined,
		          duration: duration ?? undefined,
		          uploaded: uploaded ?? undefined,
		          publishedWithinDays: publishedWithinDays ?? undefined
		        })
		      : null;

		    const items = await Promise.all(page.map((r) => buildVideoListItem(r)));
        let itemsWithLikedByMe = items as Array<(typeof items)[number] & { likedByMe?: boolean }>;
        if (viewer) {
          const ids = items.map((it) => it.videoId);
          const set = await likedVideoIdSetForUser(viewer.userId, ids);
          itemsWithLikedByMe = items.map((it) => ({ ...it, likedByMe: set.has(it.videoId) }));
        }

		    // Prefer `items` (used by the web app) but keep `videos` as a backwards-compatible alias.
		    return { items: itemsWithLikedByMe, videos: itemsWithLikedByMe, nextCursor };
		  });

		  app.get("/v1/users/:userId/videos", async (req, reply) => {
		    const { userId } = userIdParamsSchema.parse(req.params);

		    const query = listVideosQuerySchema.parse(req.query ?? {});
		    const q = query.q?.trim();
		    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
		    const sort = query.sort ?? "new";
        const viewer = await authenticate(req.headers as Record<string, unknown>);
        if (sort === "likes") return reply.code(400).send({ error: "BAD_REQUEST" });

		    let cursorCreatedAt: string | null = null;
		    let cursorId: string | null = null;
		    let cursorViewCount: number | null = null;
		    if (query.cursor) {
		      const decoded = (() => {
		        try {
		          return decodeCursor(query.cursor);
		        } catch {
		          return null;
		        }
		      })();
		      const cursorSort =
		        decoded && typeof decoded === "object" && "sort" in decoded ? (decoded as { sort?: unknown }).sort : undefined;
		      if (
		        !decoded ||
		        decoded.t !== "videos_user_public" ||
		        decoded.userId !== userId ||
		        decoded.q !== (q ?? undefined) ||
		        (cursorSort ?? "new") !== sort
		      ) {
		        badCursor(reply);
		        return;
		      }
		      cursorCreatedAt = decoded.createdAt;
		      cursorId = decoded.id;
		      if (sort === "views") {
		        const raw =
		          decoded && typeof decoded === "object" && "viewCount" in decoded
		            ? (decoded as { viewCount?: unknown }).viewCount
		            : undefined;
		        if (typeof raw !== "number") {
		          badCursor(reply);
		          return;
		        }
		        cursorViewCount = raw;
		      }
		    }

		    const params: Array<string | number> = [userId];
		    let where = `WHERE v.status = 'published' AND v.hidden_at IS NULL AND v.created_by_user_id = $1`;
		    if (q) {
		      params.push(`%${q}%`);
		      where += ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
		    }
		    if (cursorCreatedAt && cursorId) {
		      if (sort === "views") {
		        if (cursorViewCount === null) {
		          badCursor(reply);
		          return;
		        }
		        params.push(cursorViewCount, cursorCreatedAt, cursorId);
		        where += ` AND (v.view_count, v.created_at, v.id) < ($${params.length - 2}::int, $${params.length - 1}::timestamptz, $${params.length}::uuid)`;
		      } else {
		        params.push(cursorCreatedAt, cursorId);
		        where += ` AND (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
		      }
		    }
		    params.push(limit);

		    const { rows } = await deps.pool.query<VideoListRow>(
		      `
			          SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
			                 COALESCE(lc.like_count, 0)::int AS like_count,
			                 t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
			                 COALESCE(vt.tags, '{}') as tags,
			                 u.id as creator_user_id,
			                 u.display_name as creator_display_name,
			                 u.avatar_bucket as creator_avatar_bucket,
		               u.avatar_object_key as creator_avatar_object_key,
		               u.avatar_content_type as creator_avatar_content_type
		        FROM videos v
		        LEFT JOIN video_thumbnails t ON t.video_id = v.id
	        LEFT JOIN LATERAL (
	          SELECT array_agg(tag ORDER BY tag) AS tags
	          FROM video_tags vt
	          WHERE vt.video_id = v.id
	        ) vt ON TRUE
          LEFT JOIN LATERAL (
            SELECT COUNT(*) AS like_count
            FROM video_likes vl
            WHERE vl.video_id = v.id
          ) lc ON TRUE
			        LEFT JOIN users u ON u.id = v.created_by_user_id
			        ${where}
		        ORDER BY ${
		          sort === "views"
		            ? "v.view_count DESC, v.created_at DESC, v.id DESC"
		            : "v.created_at DESC, v.id DESC"
		        }
		        LIMIT $${params.length} + 1
		      `,
		      params
		    );

		    const page = rows.slice(0, limit);
		    const last = rows.length > limit ? page[page.length - 1] : null;
		    const nextCursor = last
		      ? encodeCursor({
		          v: 1,
		          t: "videos_user_public",
		          createdAt: last.created_at.toISOString(),
		          id: last.id,
		          sort,
		          viewCount: sort === "views" ? last.view_count : undefined,
		          q: q ?? undefined,
		          userId
		        })
		      : null;

		    const items = await Promise.all(page.map((r) => buildVideoListItem(r)));
        let itemsWithLikedByMe = items as Array<(typeof items)[number] & { likedByMe?: boolean }>;
        if (viewer) {
          const ids = items.map((it) => it.videoId);
          const set = await likedVideoIdSetForUser(viewer.userId, ids);
          itemsWithLikedByMe = items.map((it) => ({ ...it, likedByMe: set.has(it.videoId) }));
        }
		    return reply.code(200).send({ items: itemsWithLikedByMe, videos: itemsWithLikedByMe, nextCursor });
		  });

		  app.get("/v1/tags", async (req, reply) => {
		    const query = tagsIndexQuerySchema.parse(req.query ?? {});
		    const q = query.q?.trim();
		    const qNorm = q ? q.toLowerCase() : undefined;
		    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
		    const sort = query.sort ?? "popular";

		    let cursorPublishedVideoCount: number | null = null;
		    let cursorTag: string | null = null;
		    if (query.cursor) {
		      const decoded = (() => {
		        try {
		          return decodeTagsCursor(query.cursor);
		        } catch {
		          return null;
		        }
		      })();
		      const cursorSort =
		        decoded && typeof decoded === "object" && "sort" in decoded ? (decoded as { sort?: unknown }).sort : undefined;
		      if (!decoded || decoded.q !== qNorm || (cursorSort ?? "popular") !== sort) {
		        badCursor(reply);
		        return;
		      }
		      cursorTag = decoded.tag;
		      cursorPublishedVideoCount = typeof decoded.publishedVideoCount === "number" ? decoded.publishedVideoCount : null;
		      if (sort === "popular" && cursorPublishedVideoCount === null) {
		        badCursor(reply);
		        return;
		      }
		    }

		    const params: Array<string | number> = [];
		    let innerWhere = `WHERE v.status = 'published' AND v.hidden_at IS NULL`;
		    if (q) {
		      params.push(`%${q}%`);
		      innerWhere += ` AND vt.tag ILIKE $${params.length}`;
		    }

		    let outerWhere = "";
		    if (cursorTag !== null) {
		      if (sort === "popular") {
		        params.push(cursorPublishedVideoCount as number, cursorTag);
		        outerWhere = `WHERE (published_video_count < $${params.length - 1} OR (published_video_count = $${params.length - 1} AND tag > $${params.length}))`;
		      } else {
		        params.push(cursorTag);
		        outerWhere = `WHERE tag > $${params.length}`;
		      }
		    }

		    params.push(limit);
		    const { rows } = await deps.pool.query<{ tag: string; published_video_count: number }>(
		      `
		        WITH tag_counts AS (
		          SELECT vt.tag, COUNT(*)::int AS published_video_count
		          FROM video_tags vt
		          JOIN videos v ON v.id = vt.video_id
		          ${innerWhere}
		          GROUP BY vt.tag
		        )
		        SELECT tag, published_video_count
		        FROM tag_counts
		        ${outerWhere}
		        ORDER BY ${sort === "az" ? "tag ASC" : "published_video_count DESC, tag ASC"}
		        LIMIT $${params.length} + 1
		      `,
		      params
		    );

		    const page = rows.slice(0, limit);
		    const last = rows.length > limit ? page[page.length - 1] : null;
		    const nextCursor = last
		      ? encodeTagsCursor({
		          v: 1,
		          t: "tags",
		          tag: last.tag,
		          sort,
		          publishedVideoCount: sort === "popular" ? last.published_video_count : undefined,
		          q: qNorm
		        })
		      : null;

		    const items = page.map((r) => ({ tag: r.tag, publishedVideoCount: r.published_video_count }));
		    return reply.code(200).send({ items, nextCursor });
		  });

		  // Iter-4 (F057): tag bundles (public).
		  app.get("/v1/tag-bundles", async (_req, reply) => {
		    const { rows } = await deps.pool.query<{
		      id: string;
		      title: string;
		      description: string | null;
		      tags: string[];
		    }>(
		      `
		        SELECT id, title, description, tags
		        FROM tag_bundles
		        ORDER BY position ASC, created_at DESC, id DESC
		        LIMIT 200
		      `
		    );

		    const items = rows.map((r) => ({
		      bundleId: r.id,
		      title: r.title,
		      description: r.description,
		      tags: Array.isArray(r.tags) ? r.tags : []
		    }));
		    return reply.code(200).send({ items });
		  });

		  // Iter-4 (F058): tag bundles admin endpoints.
		  const tagBundleIdParamsSchema = z.object({ bundleId: z.string().uuid() });

		  const tagBundleTitleSchema = z.string().trim().min(1).max(100);
		  const tagBundleDescriptionSchema = z.string().trim().max(500);
		  const tagBundleTagsSchema = z.array(tagValueSchema).max(20);

		  app.get("/v1/admin/tag-bundles", async (req, reply) => {
		    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

		    const { rows } = await deps.pool.query<{
		      id: string;
		      title: string;
		      description: string | null;
		      tags: string[];
		      position: number;
		    }>(
		      `
		        SELECT id, title, description, tags, position
		        FROM tag_bundles
		        ORDER BY position ASC, created_at DESC, id DESC
		        LIMIT 500
		      `
		    );

		    const items = rows.map((r) => ({
		      bundleId: r.id,
		      title: r.title,
		      description: r.description,
		      tags: Array.isArray(r.tags) ? r.tags : [],
		      position: r.position
		    }));
		    return reply.code(200).send({ items });
		  });

		  app.post("/v1/admin/tag-bundles", async (req, reply) => {
		    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

		    const body = z
		      .object({
		        title: tagBundleTitleSchema,
		        description: tagBundleDescriptionSchema.optional(),
		        tags: tagBundleTagsSchema
		      })
		      .passthrough()
		      .parse(req.body ?? {});

		    const id = randomUUID();
		    const tags = dedupeTags(body.tags);
		    const title = body.title.trim();
		    const description = body.description?.trim() || null;

		    const { rows } = await deps.pool.query<{ next: number }>(`SELECT COALESCE(MAX(position), -1) + 1 AS next FROM tag_bundles`);
		    const position = rows[0]?.next ?? 0;

		    await deps.pool.query(
		      `
		        INSERT INTO tag_bundles (id, title, description, tags, position)
		        VALUES ($1, $2, $3, $4::text[], $5)
		      `,
		      [id, title, description, tags, position]
		    );

		    await insertAdminAuditLog({
		      headers: req.headers as Record<string, unknown>,
		      action: "tag_bundle.create",
		      targetType: "tag_bundle",
		      targetId: id,
		      meta: { title, tagCount: tags.length }
		    });

		    return reply.code(200).send({ bundleId: id, position });
		  });

		  app.patch("/v1/admin/tag-bundles/:bundleId", async (req, reply) => {
		    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

		    const { bundleId } = tagBundleIdParamsSchema.parse(req.params);
		    const body = z
		      .object({
		        title: tagBundleTitleSchema.optional(),
		        description: tagBundleDescriptionSchema.nullable().optional(),
		        tags: tagBundleTagsSchema.optional(),
		        position: z.coerce.number().int().nonnegative().optional()
		      })
		      .passthrough()
		      .parse(req.body ?? {});

		    if (body.title === undefined && body.description === undefined && body.tags === undefined && body.position === undefined) {
		      return reply.code(400).send({ error: "BAD_REQUEST" });
		    }

		    const { rows: existingRows } = await deps.pool.query<{ position: number }>(
		      `SELECT position FROM tag_bundles WHERE id = $1 LIMIT 1`,
		      [bundleId]
		    );
		    const existing = existingRows[0];
		    if (!existing) return reply.code(404).send({ error: "NOT_FOUND" });

		    await deps.pool.query("BEGIN");
		    try {
		      if (body.position !== undefined && body.position !== existing.position) {
		        const newPos = body.position;
		        const oldPos = existing.position;

		        const { rows: maxRows } = await deps.pool.query<{ max: number }>(`SELECT COALESCE(MAX(position), 0) AS max FROM tag_bundles`);
		        const maxPos = maxRows[0]?.max ?? 0;
		        const clamped = Math.min(newPos, maxPos);

		        if (clamped < oldPos) {
		          await deps.pool.query(
		            `
		              UPDATE tag_bundles
		              SET position = position + 1, updated_at = now()
		              WHERE id <> $1 AND position >= $2 AND position < $3
		            `,
		            [bundleId, clamped, oldPos]
		          );
		        } else if (clamped > oldPos) {
		          await deps.pool.query(
		            `
		              UPDATE tag_bundles
		              SET position = position - 1, updated_at = now()
		              WHERE id <> $1 AND position > $2 AND position <= $3
		            `,
		            [bundleId, oldPos, clamped]
		          );
		        }

		        await deps.pool.query(`UPDATE tag_bundles SET position = $2, updated_at = now() WHERE id = $1`, [bundleId, clamped]);
		      }

		      const sets: string[] = [];
		      const params: Array<string | string[] | null> = [bundleId];
		      if (body.title !== undefined) {
		        params.push(body.title.trim());
		        sets.push(`title = $${params.length}::text`);
		      }
		      if (body.description !== undefined) {
		        params.push(body.description === null ? null : body.description.trim() || null);
		        sets.push(`description = $${params.length}::text`);
		      }
		      if (body.tags !== undefined) {
		        params.push(dedupeTags(body.tags));
		        sets.push(`tags = $${params.length}::text[]`);
		      }
		      if (sets.length > 0) {
		        sets.push("updated_at = now()");
		        await deps.pool.query(`UPDATE tag_bundles SET ${sets.join(", ")} WHERE id = $1`, params);
		      }

		      await deps.pool.query("COMMIT");
		    } catch (err) {
		      await deps.pool.query("ROLLBACK");
		      throw err;
		    }

		    await insertAdminAuditLog({
		      headers: req.headers as Record<string, unknown>,
		      action: "tag_bundle.update",
		      targetType: "tag_bundle",
		      targetId: bundleId
		    });

		    return reply.code(200).send({ ok: true });
		  });

		  app.delete("/v1/admin/tag-bundles/:bundleId", async (req, reply) => {
		    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

		    const { bundleId } = tagBundleIdParamsSchema.parse(req.params);

		    const { rows: existingRows } = await deps.pool.query<{ position: number }>(
		      `SELECT position FROM tag_bundles WHERE id = $1 LIMIT 1`,
		      [bundleId]
		    );
		    const existing = existingRows[0];
		    if (!existing) return reply.code(404).send({ error: "NOT_FOUND" });

		    await deps.pool.query("BEGIN");
		    try {
		      await deps.pool.query(`DELETE FROM tag_bundles WHERE id = $1`, [bundleId]);
		      await deps.pool.query(`UPDATE tag_bundles SET position = position - 1, updated_at = now() WHERE position > $1`, [
		        existing.position
		      ]);
		      await deps.pool.query("COMMIT");
		    } catch (err) {
		      await deps.pool.query("ROLLBACK");
		      throw err;
		    }

		    await insertAdminAuditLog({
		      headers: req.headers as Record<string, unknown>,
		      action: "tag_bundle.delete",
		      targetType: "tag_bundle",
		      targetId: bundleId
		    });

		    return reply.code(200).send({ ok: true });
		  });

		  // Iter-3 (F035): search typeahead suggestions (published-only).
		  app.get("/v1/search/suggest", async (req, reply) => {
		    const query = searchSuggestQuerySchema.parse(req.query ?? {});
		    const q = query.q.trim();
		    const like = `%${q}%`;

		    const [tagsRes, channelsRes, videosRes] = await Promise.all([
		      deps.pool.query<{ tag: string; published_video_count: number }>(
		        `
		          SELECT vt.tag, COUNT(*)::int AS published_video_count
		          FROM video_tags vt
		          JOIN videos v ON v.id = vt.video_id
		          WHERE v.status = 'published' AND v.hidden_at IS NULL AND vt.tag ILIKE $1
		          GROUP BY vt.tag
		          ORDER BY published_video_count DESC, vt.tag ASC
		          LIMIT 8
		        `,
		        [like]
		      ),
		      deps.pool.query<{
		        id: string;
		        display_name: string | null;
		        avatar_bucket: string | null;
		        avatar_object_key: string | null;
		        avatar_content_type: string | null;
		      }>(
		        `
		          SELECT u.id, u.display_name, u.avatar_bucket, u.avatar_object_key, u.avatar_content_type
		          FROM users u
		          WHERE u.display_name ILIKE $1
		            AND EXISTS (SELECT 1 FROM videos v WHERE v.created_by_user_id = u.id AND v.status = 'published' AND v.hidden_at IS NULL)
		          ORDER BY u.display_name ASC NULLS LAST, u.id ASC
		          LIMIT 8
		        `,
		        [like]
		      ),
		      deps.pool.query<{
		        id: string;
		        title: string;
		        thumb_bucket: string | null;
		        thumb_object_key: string | null;
		        thumb_content_type: string | null;
		      }>(
		        `
		          SELECT v.id, v.title, t.bucket AS thumb_bucket, t.object_key AS thumb_object_key, t.content_type AS thumb_content_type
		          FROM videos v
		          LEFT JOIN video_thumbnails t ON t.video_id = v.id
		          WHERE v.status = 'published' AND v.hidden_at IS NULL AND v.title ILIKE $1
		          ORDER BY v.created_at DESC, v.id DESC
		          LIMIT 8
		        `,
		        [like]
		      )
		    ]);

		    const tags = tagsRes.rows.map((r) => ({ tag: r.tag, publishedVideoCount: r.published_video_count }));
		    const channels = await Promise.all(
		      channelsRes.rows.map(async (r) => ({
		        userId: r.id,
		        displayName: displayNameOrShortId(r.display_name, r.id),
		        avatarUrl: await buildAvatarUrl({ bucket: r.avatar_bucket, objectKey: r.avatar_object_key, contentType: r.avatar_content_type })
		      }))
		    );
		    const videos = await Promise.all(
		      videosRes.rows.map(async (r) => ({
		        videoId: r.id,
		        title: r.title,
		        thumbnailUrl: await buildThumbnailUrl({
		          bucket: r.thumb_bucket,
		          objectKey: r.thumb_object_key,
		          contentType: r.thumb_content_type
		        })
		      }))
		    );

		    return reply.code(200).send({ tags, channels, videos });
		  });

		  // Iter-3 (F037): tag creators aggregation (published-only).
		  app.get("/v1/tags/:tag/creators", async (req, reply) => {
		    const { tag } = tagParamsSchema.parse(req.params);
		    const query = z
		      .object({ limit: z.coerce.number().int().positive().optional() })
		      .passthrough()
		      .parse(req.query ?? {});
		    const limit = Math.min(query.limit ?? 20, 100);

		    const { rows } = await deps.pool.query<{
		      user_id: string;
		      display_name: string | null;
		      avatar_bucket: string | null;
		      avatar_object_key: string | null;
		      avatar_content_type: string | null;
		      published_video_count: number;
		    }>(
		      `
		        SELECT
		          v.created_by_user_id AS user_id,
		          u.display_name,
		          u.avatar_bucket,
		          u.avatar_object_key,
		          u.avatar_content_type,
		          COUNT(*)::int AS published_video_count
		        FROM video_tags vt
		        JOIN videos v ON v.id = vt.video_id
		        JOIN users u ON u.id = v.created_by_user_id
		        WHERE vt.tag = $1 AND v.status = 'published' AND v.hidden_at IS NULL AND v.created_by_user_id IS NOT NULL
		        GROUP BY v.created_by_user_id, u.display_name, u.avatar_bucket, u.avatar_object_key, u.avatar_content_type
		        ORDER BY published_video_count DESC, user_id ASC
		        LIMIT $2
		      `,
		      [tag, limit]
		    );

		    const items = await Promise.all(
		      rows.map(async (r) => ({
		        userId: r.user_id,
		        displayName: displayNameOrShortId(r.display_name, r.user_id),
		        avatarUrl: await buildAvatarUrl({ bucket: r.avatar_bucket, objectKey: r.avatar_object_key, contentType: r.avatar_content_type }),
		        publishedVideoCount: r.published_video_count
		      }))
		    );
		    return reply.code(200).send({ items });
		  });

		  // Iter-3 (F039): featured shelf (published-only).
		  app.get("/v1/featured", async (_req, reply) => {
		    const [videosRes, groupsRes] = await Promise.all([
		      deps.pool.query<VideoListRow>(
		        `
		        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
		               COALESCE(lc.like_count, 0)::int AS like_count,
		               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
		               COALESCE(vt.tags, '{}') as tags,
	               u.id as creator_user_id,
		               u.display_name as creator_display_name,
		               u.avatar_bucket as creator_avatar_bucket,
		                 u.avatar_object_key as creator_avatar_object_key,
		                 u.avatar_content_type as creator_avatar_content_type
		          FROM featured_items fi
		          JOIN videos v ON v.id = fi.target_id
		          LEFT JOIN video_thumbnails t ON t.video_id = v.id
			          LEFT JOIN LATERAL (
			            SELECT array_agg(tag ORDER BY tag) AS tags
			            FROM video_tags vt
			            WHERE vt.video_id = v.id
			          ) vt ON TRUE
			          LEFT JOIN LATERAL (
			            SELECT COUNT(*) AS like_count
			            FROM video_likes vl
			            WHERE vl.video_id = v.id
			          ) lc ON TRUE
			          LEFT JOIN users u ON u.id = v.created_by_user_id
		          WHERE fi.kind = 'video' AND v.status = 'published' AND v.hidden_at IS NULL
		          ORDER BY fi.position ASC, fi.created_at DESC, v.id ASC
		          LIMIT 200
		        `
		      ),
		      deps.pool.query<{
		        id: string;
		        name: string;
		        published_count: number;
		        cover_bucket: string | null;
		        cover_object_key: string | null;
		        cover_content_type: string | null;
		      }>(
		        `
		          SELECT
		            g.id,
		            g.name,
		            pub.published_count::int AS published_count,
		            COALESCE(vt_selected.bucket, vt_fallback.bucket) AS cover_bucket,
		            COALESCE(vt_selected.object_key, vt_fallback.object_key) AS cover_object_key,
		            COALESCE(vt_selected.content_type, vt_fallback.content_type) AS cover_content_type
		          FROM featured_items fi
		          JOIN groups g ON g.id = fi.target_id
		          JOIN LATERAL (
		            SELECT COUNT(*) AS published_count
		            FROM group_videos gv
		            JOIN videos v ON v.id = gv.video_id
		            WHERE gv.group_id = g.id AND v.status = 'published' AND v.hidden_at IS NULL
		          ) pub ON TRUE
		          LEFT JOIN LATERAL (
		            SELECT v.id AS cover_video_id
		            FROM group_videos gv
		            JOIN videos v ON v.id = gv.video_id
		            WHERE gv.group_id = g.id AND g.cover_video_id IS NOT NULL AND v.id = g.cover_video_id AND v.status = 'published' AND v.hidden_at IS NULL
		            LIMIT 1
		          ) selected_cover ON TRUE
		          LEFT JOIN video_thumbnails vt_selected ON vt_selected.video_id = selected_cover.cover_video_id
		          LEFT JOIN LATERAL (
		            SELECT v.id AS cover_video_id
		            FROM group_videos gv
		            JOIN videos v ON v.id = gv.video_id
		            WHERE gv.group_id = g.id AND v.status = 'published' AND v.hidden_at IS NULL
		            ORDER BY gv.created_at ASC, v.id ASC
		            LIMIT 1
		          ) fallback_cover ON TRUE
		          LEFT JOIN video_thumbnails vt_fallback ON vt_fallback.video_id = fallback_cover.cover_video_id
		          WHERE fi.kind = 'group' AND pub.published_count > 0 AND g.hidden_at IS NULL AND g.visibility = 'public'
		          ORDER BY fi.position ASC, fi.created_at DESC, g.id ASC
		          LIMIT 200
		        `
		      )
		    ]);

		    const videos = await Promise.all(videosRes.rows.map((r) => buildVideoListItem(r)));
		    const groups = await Promise.all(
		      groupsRes.rows.map(async (r) => ({
		        groupId: r.id,
		        name: r.name,
		        videoCount: r.published_count,
		        coverThumbnailUrl: await buildThumbnailUrl({
		          bucket: r.cover_bucket,
		          objectKey: r.cover_object_key,
		          contentType: r.cover_content_type
		        })
		      }))
		    );

		    return reply.code(200).send({ videos, groups });
		  });

		  // Iter-3 (F040): featured manager endpoints (bearer-admin only).
		  app.get("/v1/admin/featured", async (req, reply) => {
		    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

		    const [videosRes, groupsRes] = await Promise.all([
		      deps.pool.query<{ video_id: string; position: number }>(
		        `
		          SELECT fi.target_id AS video_id, fi.position
		          FROM featured_items fi
		          JOIN videos v ON v.id = fi.target_id
		          WHERE fi.kind = 'video' AND v.status = 'published' AND v.hidden_at IS NULL
		          ORDER BY fi.position ASC, fi.created_at DESC, fi.target_id ASC
		        `
		      ),
		      deps.pool.query<{ group_id: string; position: number }>(
		        `
		          SELECT fi.target_id AS group_id, fi.position
		          FROM featured_items fi
		          JOIN groups g ON g.id = fi.target_id
		          WHERE fi.kind = 'group'
		            AND g.hidden_at IS NULL
		            AND g.visibility = 'public'
		            AND EXISTS (
		              SELECT 1
		              FROM group_videos gv
		              JOIN videos v ON v.id = gv.video_id
		              WHERE gv.group_id = g.id AND v.status = 'published' AND v.hidden_at IS NULL
		            )
		          ORDER BY fi.position ASC, fi.created_at DESC, fi.target_id ASC
		        `
		      )
		    ]);

		    const videos = videosRes.rows.map((r) => ({ videoId: r.video_id, position: r.position }));
		    const groups = groupsRes.rows.map((r) => ({ groupId: r.group_id, position: r.position }));
		    return reply.code(200).send({ videos, groups });
		  });

		  app.put("/v1/admin/featured", async (req, reply) => {
		    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

		    const body = z
		      .object({
		        videos: z.array(z.object({ videoId: z.string().uuid(), position: z.coerce.number().int() })).optional(),
		        groups: z.array(z.object({ groupId: z.string().uuid(), position: z.coerce.number().int() })).optional()
		      })
		      .passthrough()
		      .parse(req.body ?? {});

		    const videos = body.videos ?? [];
		    const groups = body.groups ?? [];

		    const videoIdSet = new Set(videos.map((v) => v.videoId));
		    if (videoIdSet.size !== videos.length) return reply.code(400).send({ error: "BAD_REQUEST" });
		    const groupIdSet = new Set(groups.map((g) => g.groupId));
		    if (groupIdSet.size !== groups.length) return reply.code(400).send({ error: "BAD_REQUEST" });

		    if (videos.length > 0) {
		      const { rows } = await deps.pool.query<{ id: string; status: string; hidden_at: Date | null }>(
		        `SELECT id, status, hidden_at FROM videos WHERE id = ANY($1::uuid[])`,
		        [videos.map((v) => v.videoId)]
		      );
		      const byId = new Map(rows.map((r) => [r.id, { status: r.status, hiddenAt: r.hidden_at }]));
		      if (byId.size !== videos.length) return reply.code(404).send({ error: "NOT_FOUND" });
		      for (const v of videos) {
		        const info = byId.get(v.videoId);
		        if (!info || info.status !== "published" || info.hiddenAt) return reply.code(400).send({ error: "BAD_REQUEST" });
		      }
		    }

		    if (groups.length > 0) {
		      const ids = groups.map((g) => g.groupId);
		      const { rows: existRows } = await deps.pool.query<{ id: string }>(`SELECT id FROM groups WHERE id = ANY($1::uuid[])`, [ids]);
		      if (existRows.length !== groups.length) return reply.code(404).send({ error: "NOT_FOUND" });

		      const { rows: okRows } = await deps.pool.query<{ id: string }>(
		        `
		          SELECT g.id
		          FROM groups g
		          WHERE g.id = ANY($1::uuid[])
		            AND g.hidden_at IS NULL
		            AND g.visibility = 'public'
		            AND EXISTS (
		              SELECT 1
		              FROM group_videos gv
		              JOIN videos v ON v.id = gv.video_id
		              WHERE gv.group_id = g.id AND v.status = 'published' AND v.hidden_at IS NULL
		            )
		        `,
		        [ids]
		      );
		      if (okRows.length !== groups.length) return reply.code(400).send({ error: "BAD_REQUEST" });
		    }

		    await deps.pool.query("BEGIN");
		    try {
		      await deps.pool.query(`DELETE FROM featured_items`);

		      if (videos.length > 0) {
		        const ids = videos.map((v) => v.videoId);
		        const positions = videos.map((v) => v.position);
		        await deps.pool.query(
		          `
		            INSERT INTO featured_items (kind, target_id, position)
		            SELECT 'video', x.id, x.position
		            FROM unnest($1::uuid[], $2::int[]) AS x(id, position)
		          `,
		          [ids, positions]
		        );
		      }

		      if (groups.length > 0) {
		        const ids = groups.map((g) => g.groupId);
		        const positions = groups.map((g) => g.position);
		        await deps.pool.query(
		          `
		            INSERT INTO featured_items (kind, target_id, position)
		            SELECT 'group', x.id, x.position
		            FROM unnest($1::uuid[], $2::int[]) AS x(id, position)
		          `,
		          [ids, positions]
		        );
		      }

		      await deps.pool.query("COMMIT");
		    } catch (err) {
		      await deps.pool.query("ROLLBACK");
		      throw err;
		    }

		    return reply.code(200).send({ ok: true });
		  });

		  // Iter-2 (F026): followed tags (user-scoped).
		  app.put("/v1/me/followed-tags/:tag", async (req, reply) => {
		    const user = await requireUser(req.headers as Record<string, unknown>, reply);
		    if (!user) return;

		    const { tag } = tagParamsSchema.parse(req.params);

		    await deps.pool.query(
		      `
		        INSERT INTO user_followed_tags (user_id, tag)
		        VALUES ($1, $2)
		        ON CONFLICT (user_id, tag) DO NOTHING
		      `,
		      [user.userId, tag]
		    );

		    return reply.code(200).send({ ok: true });
		  });

		  app.delete("/v1/me/followed-tags/:tag", async (req, reply) => {
		    const user = await requireUser(req.headers as Record<string, unknown>, reply);
		    if (!user) return;

		    const { tag } = tagParamsSchema.parse(req.params);
		    await deps.pool.query(`DELETE FROM user_followed_tags WHERE user_id = $1 AND tag = $2`, [user.userId, tag]);
		    return reply.code(200).send({ ok: true });
		  });

			  app.get("/v1/me/followed-tags", async (req, reply) => {
			    const user = await requireUser(req.headers as Record<string, unknown>, reply);
			    if (!user) return;

		    const { rows } = await deps.pool.query<{ tag: string; created_at: Date }>(
		      `
		        SELECT tag, created_at
		        FROM user_followed_tags
		        WHERE user_id = $1
		        ORDER BY created_at DESC, tag ASC
		        LIMIT 500
		      `,
		      [user.userId]
		    );

			    const items = rows.map((r) => ({ tag: r.tag, createdAt: r.created_at.toISOString() }));
			    return reply.code(200).send({ items });
			  });

			  const meFollowedTagsVideosQuerySchema = z
			    .object({
			      limit: z.coerce.number().int().positive().optional(),
			      cursor: z.string().min(1).optional(),
			      sort: z.enum(["new", "views", "likes"]).optional()
			    })
			    .passthrough();

			  app.get("/v1/me/followed-tags/videos", async (req, reply) => {
			    const user = await requireUser(req.headers as Record<string, unknown>, reply);
			    if (!user) return;

			    const query = meFollowedTagsVideosQuerySchema.parse(req.query ?? {});
			    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
			    const sort = query.sort ?? "new";

			    const requestedUnwatched = (() => {
			      const raw = (req.query as Record<string, unknown> | undefined)?.unwatched;
			      if (raw === undefined) return false;
			      const n = z.coerce.number().int().safeParse(raw);
			      if (!n.success) return "__invalid__";
			      return n.data === 1 ? true : "__invalid__";
			    })();
			    if (requestedUnwatched === "__invalid__") return reply.code(400).send({ error: "BAD_REQUEST" });

			    const paused = await historyPausedForUser(user.userId);
			    const unwatched = requestedUnwatched === true && !paused;

			    let cursorCreatedAt: string | null = null;
			    let cursorId: string | null = null;
			    let cursorViewCount: number | null = null;
			    let cursorLikeCount: number | null = null;
			    if (query.cursor) {
			      const decoded = (() => {
			        try {
			          return decodeCursor(query.cursor);
			        } catch {
			          return null;
			        }
			      })();
			      const cursorSort =
			        decoded && typeof decoded === "object" && "sort" in decoded ? (decoded as { sort?: unknown }).sort : undefined;
			      const cursorUnwatched =
			        decoded && typeof decoded === "object" && "unwatched" in decoded ? (decoded as { unwatched?: unknown }).unwatched : undefined;
			      if (
			        !decoded ||
			        decoded.t !== "followed_tags_videos_me" ||
			        decoded.userId !== user.userId ||
			        (cursorSort ?? "new") !== sort ||
			        (cursorUnwatched ?? false) !== requestedUnwatched
			      ) {
			        badCursor(reply);
			        return;
			      }
			      cursorCreatedAt = decoded.createdAt;
			      cursorId = decoded.id;
			      if (sort === "views") {
			        const raw =
			          decoded && typeof decoded === "object" && "viewCount" in decoded
			            ? (decoded as { viewCount?: unknown }).viewCount
			            : undefined;
			        if (typeof raw !== "number") {
			          badCursor(reply);
			          return;
			        }
			        cursorViewCount = raw;
			      } else if (sort === "likes") {
			        const raw =
			          decoded && typeof decoded === "object" && "likeCount" in decoded
			            ? (decoded as { likeCount?: unknown }).likeCount
			            : undefined;
			        if (typeof raw !== "number") {
			          badCursor(reply);
			          return;
			        }
			        cursorLikeCount = raw;
			      }
			    }

			    const params: Array<string | number> = [user.userId];
			    let where = `WHERE v.status = 'published' AND v.hidden_at IS NULL`;
			    if (unwatched) {
			      where += ` AND NOT EXISTS (SELECT 1 FROM watch_history_events h WHERE h.user_id = $1 AND h.video_id = v.id)`;
			    }
			    if (cursorCreatedAt && cursorId) {
			      if (sort === "views") {
			        if (cursorViewCount === null) {
			          badCursor(reply);
			          return;
			        }
			        params.push(cursorViewCount, cursorCreatedAt, cursorId);
			        where += ` AND (v.view_count, v.created_at, v.id) < ($${params.length - 2}::int, $${params.length - 1}::timestamptz, $${params.length}::uuid)`;
			      } else if (sort === "likes") {
			        if (cursorLikeCount === null) {
			          badCursor(reply);
			          return;
			        }
			        params.push(cursorLikeCount, cursorCreatedAt, cursorId);
			        where += ` AND (COALESCE(lc.like_count, 0)::int, v.published_at, v.id) < ($${params.length - 2}::int, $${params.length - 1}::timestamptz, $${params.length}::uuid)`;
			      } else {
			        params.push(cursorCreatedAt, cursorId);
			        where += ` AND (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
			      }
			    }
			    params.push(limit);

			    const { rows } = await deps.pool.query<VideoListRow>(
			      `
			        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
			               COALESCE(lc.like_count, 0)::int AS like_count,
			               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
			               COALESCE(tags_agg.tags, '{}') as tags,
			               u.id as creator_user_id,
			               u.display_name as creator_display_name,
			               u.avatar_bucket as creator_avatar_bucket,
			               u.avatar_object_key as creator_avatar_object_key,
			               u.avatar_content_type as creator_avatar_content_type
			        FROM (
			          SELECT DISTINCT vt.video_id
			          FROM user_followed_tags uft
			          JOIN video_tags vt ON vt.tag = uft.tag
			          WHERE uft.user_id = $1
			        ) matched
			        JOIN videos v ON v.id = matched.video_id
			        LEFT JOIN video_thumbnails t ON t.video_id = v.id
			        LEFT JOIN LATERAL (
			          SELECT COUNT(*) AS like_count
			          FROM video_likes vl
			          WHERE vl.video_id = v.id
			        ) lc ON TRUE
			        LEFT JOIN LATERAL (
			          SELECT array_agg(tag ORDER BY tag) AS tags
			          FROM video_tags vt2
			          WHERE vt2.video_id = v.id
			        ) tags_agg ON TRUE
			        LEFT JOIN users u ON u.id = v.created_by_user_id
			        ${where}
			        ORDER BY ${
			          sort === "views"
			            ? "v.view_count DESC, v.created_at DESC, v.id DESC"
			            : sort === "likes"
			              ? "COALESCE(lc.like_count, 0) DESC, v.published_at DESC NULLS LAST, v.id DESC"
			              : "v.created_at DESC, v.id DESC"
			        }
			        LIMIT $${params.length} + 1
			      `,
			      params
			    );

			    const page = rows.slice(0, limit);
			    const last = rows.length > limit ? page[page.length - 1] : null;
			    const nextCursor = last
			      ? encodeCursor({
			          v: 1,
			          t: "followed_tags_videos_me",
			          createdAt: (sort === "likes" ? (last.published_at ?? last.created_at) : last.created_at).toISOString(),
			          id: last.id,
			          userId: user.userId,
			          sort,
			          viewCount: sort === "views" ? last.view_count : undefined,
			          likeCount: sort === "likes" ? last.like_count : undefined,
			          unwatched: requestedUnwatched || undefined
			        })
			      : null;

			    const baseItems = await Promise.all(page.map((r) => buildVideoListItem(r)));
			    const ids = baseItems.map((it) => it.videoId);
			    const set = await likedVideoIdSetForUser(user.userId, ids);
			    const items = baseItems.map((it) => ({ ...it, likedByMe: set.has(it.videoId) }));

			    return reply.code(200).send({ items, videos: items, nextCursor });
			  });

			  app.get("/v1/tags/:tag", async (req, reply) => {
			    const { tag } = tagParamsSchema.parse(req.params);

		    const query = listVideosQuerySchema.parse(req.query ?? {});
		    const q = query.q?.trim();
		    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
		    const sort = query.sort ?? "new";
        const viewer = await authenticate(req.headers as Record<string, unknown>);

		    let cursorCreatedAt: string | null = null;
		    let cursorId: string | null = null;
		    let cursorViewCount: number | null = null;
        let cursorLikeCount: number | null = null;
		    if (query.cursor) {
		      const decoded = (() => {
		        try {
		          return decodeCursor(query.cursor);
		        } catch {
		          return null;
		        }
		      })();
		      const cursorSort =
		        decoded && typeof decoded === "object" && "sort" in decoded ? (decoded as { sort?: unknown }).sort : undefined;
		      if (
		        !decoded ||
		        decoded.t !== "videos_tag_public" ||
		        decoded.tag !== tag ||
		        decoded.q !== (q ?? undefined) ||
		        (cursorSort ?? "new") !== sort
		      ) {
		        badCursor(reply);
		        return;
		      }
		      cursorCreatedAt = decoded.createdAt;
		      cursorId = decoded.id;
		      if (sort === "views") {
		        const raw =
		          decoded && typeof decoded === "object" && "viewCount" in decoded
		            ? (decoded as { viewCount?: unknown }).viewCount
		            : undefined;
		        if (typeof raw !== "number") {
		          badCursor(reply);
		          return;
		        }
		        cursorViewCount = raw;
		      } else if (sort === "likes") {
		        const raw =
		          decoded && typeof decoded === "object" && "likeCount" in decoded
		            ? (decoded as { likeCount?: unknown }).likeCount
		            : undefined;
		        if (typeof raw !== "number") {
		          badCursor(reply);
		          return;
		        }
		        cursorLikeCount = raw;
		      }
		    }

		    const params: Array<string | number> = [tag];
		    let where = `WHERE vt.tag = $1 AND v.status = 'published' AND v.hidden_at IS NULL`;
		    if (q) {
		      params.push(`%${q}%`);
		      where += ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
		    }
		    if (cursorCreatedAt && cursorId) {
		      if (sort === "views") {
		        if (cursorViewCount === null) {
		          badCursor(reply);
		          return;
		        }
		        params.push(cursorViewCount, cursorCreatedAt, cursorId);
		        where += ` AND (v.view_count, v.created_at, v.id) < ($${params.length - 2}::int, $${params.length - 1}::timestamptz, $${params.length}::uuid)`;
		      } else if (sort === "likes") {
		        if (cursorLikeCount === null) {
		          badCursor(reply);
		          return;
		        }
		        params.push(cursorLikeCount, cursorCreatedAt, cursorId);
		        where += ` AND (COALESCE(lc.like_count, 0)::int, v.published_at, v.id) < ($${params.length - 2}::int, $${params.length - 1}::timestamptz, $${params.length}::uuid)`;
		      } else {
		        params.push(cursorCreatedAt, cursorId);
		        where += ` AND (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
		      }
		    }
		    params.push(limit);

		    const { rows } = await deps.pool.query<VideoListRow>(
		      `
			        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
			               COALESCE(lc.like_count, 0)::int AS like_count,
			               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
			               COALESCE(tags_agg.tags, '{}') as tags,
			               u.id as creator_user_id,
			               u.display_name as creator_display_name,
			               u.avatar_bucket as creator_avatar_bucket,
		               u.avatar_object_key as creator_avatar_object_key,
		               u.avatar_content_type as creator_avatar_content_type
			        FROM video_tags vt
			        JOIN videos v ON v.id = vt.video_id
			        LEFT JOIN video_thumbnails t ON t.video_id = v.id
			        LEFT JOIN LATERAL (
			          SELECT COUNT(*) AS like_count
			          FROM video_likes vl
			          WHERE vl.video_id = v.id
			        ) lc ON TRUE
			        LEFT JOIN LATERAL (
			          SELECT array_agg(tag ORDER BY tag) AS tags
			          FROM video_tags vt2
			          WHERE vt2.video_id = v.id
		        ) tags_agg ON TRUE
		        LEFT JOIN users u ON u.id = v.created_by_user_id
		        ${where}
		        ORDER BY ${
		          sort === "views"
		            ? "v.view_count DESC, v.created_at DESC, v.id DESC"
		            : sort === "likes"
		              ? "COALESCE(lc.like_count, 0) DESC, v.published_at DESC NULLS LAST, v.id DESC"
		              : "v.created_at DESC, v.id DESC"
		        }
		        LIMIT $${params.length} + 1
		      `,
		      params
		    );

		    const page = rows.slice(0, limit);
		    const last = rows.length > limit ? page[page.length - 1] : null;
		    const nextCursor = last
		      ? encodeCursor({
		          v: 1,
		          t: "videos_tag_public",
		          createdAt: (sort === "likes" ? (last.published_at ?? last.created_at) : last.created_at).toISOString(),
		          id: last.id,
		          sort,
		          viewCount: sort === "views" ? last.view_count : undefined,
              likeCount: sort === "likes" ? last.like_count : undefined,
		          q: q ?? undefined,
		          tag
		        })
		      : null;

		    const items = await Promise.all(page.map((r) => buildVideoListItem(r)));
        let itemsWithLikedByMe = items as Array<(typeof items)[number] & { likedByMe?: boolean }>;
        if (viewer) {
          const ids = items.map((it) => it.videoId);
          const set = await likedVideoIdSetForUser(viewer.userId, ids);
          itemsWithLikedByMe = items.map((it) => ({ ...it, likedByMe: set.has(it.videoId) }));
        }
		    return reply.code(200).send({ items: itemsWithLikedByMe, videos: itemsWithLikedByMe, nextCursor });
		  });

			  const adminAuditLogQuerySchema = z
			    .object({
			      limit: z.coerce.number().int().positive().optional(),
			      cursor: z.string().min(1).optional(),
			      action: z.string().trim().min(1).max(200).optional(),
			      targetType: z.string().trim().min(1).max(200).optional(),
			      q: z.string().trim().min(1).max(200).optional()
			    })
			    .passthrough();

		  app.get("/v1/admin/audit-log", async (req, reply) => {
		    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

			    const query = adminAuditLogQuerySchema.parse(req.query ?? {});
			    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
			    const q = query.q?.trim() ?? null;
			    const action = query.action?.trim() ?? null;
			    const targetType = query.targetType?.trim() ?? null;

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
			      if (
			        !decoded ||
			        decoded.t !== "audit_log_admin" ||
			        decoded.q !== (q ?? undefined) ||
			        (decoded.action ?? undefined) !== (action ?? undefined) ||
			        (decoded.targetType ?? undefined) !== (targetType ?? undefined)
			      ) {
			        badCursor(reply);
			        return;
			      }
			      cursorCreatedAt = decoded.createdAt;
			      cursorId = decoded.id;
			    }

			    const params: Array<string | number> = [];
			    let where = `WHERE 1=1`;
			    if (action) {
			      params.push(action);
			      where += ` AND a.action = $${params.length}::text`;
			    }
			    if (targetType) {
			      params.push(targetType);
			      where += ` AND a.target_type = $${params.length}::text`;
			    }
			    if (q) {
			      params.push(`%${q}%`);
			      where += ` AND (a.action ILIKE $${params.length} OR a.target_type ILIKE $${params.length} OR a.target_id ILIKE $${params.length})`;
			    }
		    if (cursorCreatedAt && cursorId) {
		      params.push(cursorCreatedAt, cursorId);
		      where += ` AND (a.created_at, a.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
		    }
		    params.push(limit + 1);

		    const { rows } = await deps.pool.query<{
		      id: string;
		      actor_user_id: string | null;
		      action: string;
		      target_type: string;
		      target_id: string | null;
		      meta_json: unknown;
		      created_at: Date;
		    }>(
		      `
		        SELECT a.id, a.actor_user_id, a.action, a.target_type, a.target_id, a.meta_json, a.created_at
		        FROM admin_audit_log a
		        ${where}
		        ORDER BY a.created_at DESC, a.id DESC
		        LIMIT $${params.length}
		      `,
		      params
		    );

			    const page = rows.slice(0, limit);
			    const last = rows.length > limit ? page[page.length - 1] : null;
			    const nextCursor = last
			      ? encodeCursor({
			          v: 1,
			          t: "audit_log_admin",
			          createdAt: last.created_at.toISOString(),
			          id: last.id,
			          q: q ?? undefined,
			          action: action ?? undefined,
			          targetType: targetType ?? undefined
			        })
			      : null;

		    const items = page.map((r) => ({
		      id: r.id,
		      actorUserId: r.actor_user_id,
		      action: r.action,
		      targetType: r.target_type,
		      targetId: r.target_id,
		      meta: r.meta_json,
		      createdAt: r.created_at
		    }));

			    return reply.code(200).send({ items, nextCursor });
			  });

        // Iter-5 (F075): admin social diagnostics
        app.get("/v1/admin/diagnostics/social", async (req, reply) => {
          if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

          const [
            likesTotalRes,
            followsTotalRes,
            topLikedRes,
            topFollowedRes,
            selfFollowsRes,
            orphanLikesRes,
            orphanFollowsRes,
            likesOnHiddenOrUnpubRes
          ] = await Promise.all([
            deps.pool.query<{ c: string }>(`SELECT count(*)::text AS c FROM video_likes`),
            deps.pool.query<{ c: string }>(`SELECT count(*)::text AS c FROM user_follows`),
            deps.pool.query<{ id: string; title: string; like_count: number }>(
              `
                SELECT v.id, v.title, COUNT(vl.user_id)::int AS like_count
                FROM videos v
                JOIN video_likes vl ON vl.video_id = v.id
                WHERE v.status = 'published' AND v.hidden_at IS NULL
                GROUP BY v.id, v.title, v.published_at
                ORDER BY like_count DESC, v.published_at DESC NULLS LAST, v.id DESC
                LIMIT 10
              `
            ),
            deps.pool.query<{ id: string; display_name: string | null; follower_count: number }>(
              `
                SELECT u.id, u.display_name, COUNT(f.follower_user_id)::int AS follower_count
                FROM users u
                JOIN user_follows f ON f.followed_user_id = u.id
                GROUP BY u.id, u.display_name
                ORDER BY follower_count DESC, u.id ASC
                LIMIT 10
              `
            ),
            deps.pool.query<{ c: string }>(`SELECT count(*)::text AS c FROM user_follows WHERE follower_user_id = followed_user_id`),
            deps.pool.query<{ c: string }>(
              `
                SELECT count(*)::text AS c
                FROM video_likes vl
                LEFT JOIN videos v ON v.id = vl.video_id
                WHERE v.id IS NULL
              `
            ),
            deps.pool.query<{ c: string }>(
              `
                SELECT count(*)::text AS c
                FROM user_follows f
                LEFT JOIN users u1 ON u1.id = f.follower_user_id
                LEFT JOIN users u2 ON u2.id = f.followed_user_id
                WHERE u1.id IS NULL OR u2.id IS NULL
              `
            ),
            deps.pool.query<{ c: string }>(
              `
                SELECT count(*)::text AS c
                FROM video_likes vl
                JOIN videos v ON v.id = vl.video_id
                WHERE v.status <> 'published' OR v.hidden_at IS NOT NULL
              `
            )
          ]);

          const anomalies = [
            { kind: "self_follow_rows", count: Number(selfFollowsRes.rows[0]?.c ?? "0") },
            { kind: "orphan_like_rows", count: Number(orphanLikesRes.rows[0]?.c ?? "0") },
            { kind: "orphan_follow_rows", count: Number(orphanFollowsRes.rows[0]?.c ?? "0") },
            { kind: "likes_on_hidden_or_unpublished", count: Number(likesOnHiddenOrUnpubRes.rows[0]?.c ?? "0") }
          ].filter((a) => a.count > 0);

          const topLikedVideos = topLikedRes.rows.map((r) => ({ videoId: r.id, title: r.title, likeCount: r.like_count }));
          const topFollowedCreators = topFollowedRes.rows.map((r) => ({
            userId: r.id,
            displayName: displayNameOrShortId(r.display_name, r.id),
            followerCount: r.follower_count
          }));

          return reply.code(200).send({
            totals: {
              likes: Number(likesTotalRes.rows[0]?.c ?? "0"),
              follows: Number(followsTotalRes.rows[0]?.c ?? "0")
            },
            topLikedVideos,
            topFollowedCreators,
            anomalies
          });
        });

				  const adminVideosQuerySchema = z
				    .object({
				      limit: z.coerce.number().int().positive().optional(),
			      cursor: z.string().min(1).optional(),
		      status: z.enum(["all", "uploading", "ready", "published"]).optional(),
		      publishRequestStatus: z
		        .enum(["any", "publish_requested", "unpublish_requested", "rejected"])
		        .optional(),
	        moderation: z.enum(["all", "hidden"]).optional(),
		      q: z.string().trim().min(1).max(200).optional(),
		      sort: z.enum(["new", "views"]).optional()
		    })
		    .passthrough();

  app.get("/v1/admin/videos", async (req, reply) => {
    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

		    const query = adminVideosQuerySchema.parse(req.query ?? {});
		    const limit = Math.min(query.limit ?? 50, MAX_LIMIT);
		    const status = query.status ?? "all";
		    const publishRequestStatus = query.publishRequestStatus ?? null;
	      const moderation = query.moderation ?? "all";
		    const q = query.q?.trim();
		    const sort = query.sort ?? "new";

	    let cursorCreatedAt: string | null = null;
	    let cursorId: string | null = null;
	    let cursorViewCount: number | null = null;
	    if (query.cursor) {
		      const decoded = (() => {
		        try {
		          return decodeCursor(query.cursor);
		        } catch {
		          return null;
		        }
		      })();
		      const cursorPublishRequestStatus =
		        decoded && typeof decoded === "object" && "publishRequestStatus" in decoded
		          ? (decoded as { publishRequestStatus?: unknown }).publishRequestStatus
		          : undefined;
		      const cursorSort =
		        decoded && typeof decoded === "object" && "sort" in decoded ? (decoded as { sort?: unknown }).sort : undefined;
		      if (
		        !decoded ||
		        decoded.t !== "videos_admin" ||
		        decoded.status !== status ||
		        (cursorPublishRequestStatus ?? undefined) !== (publishRequestStatus ?? undefined) ||
	          (decoded.moderation ?? "all") !== moderation ||
		        decoded.q !== (q ?? undefined) ||
		        (cursorSort ?? "new") !== sort
		      ) {
		        badCursor(reply);
		        return;
		      }
	      cursorCreatedAt = decoded.createdAt;
	      cursorId = decoded.id;
	      if (sort === "views") {
	        const raw =
	          decoded && typeof decoded === "object" && "viewCount" in decoded
	            ? (decoded as { viewCount?: unknown }).viewCount
	            : undefined;
	        if (typeof raw !== "number") {
	          badCursor(reply);
	          return;
	        }
	        cursorViewCount = raw;
	      }
	    }

    const params: Array<string | number> = [];
	    let where = "";
	    if (status !== "all") {
	      params.push(status);
	      where = `WHERE v.status = $${params.length}`;
	    }
	    if (publishRequestStatus) {
	      if (publishRequestStatus === "any") {
	        where += where ? ` AND v.publish_request_status <> 'none'` : `WHERE v.publish_request_status <> 'none'`;
	      } else {
	        params.push(publishRequestStatus);
	        where += where ? ` AND v.publish_request_status = $${params.length}::text` : `WHERE v.publish_request_status = $${params.length}::text`;
	      }
	    }
	    if (q) {
	      params.push(`%${q}%`);
	      where += where
	        ? ` AND (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`
	        : `WHERE (v.title ILIKE $${params.length} OR v.description ILIKE $${params.length})`;
    }
    if (moderation === "hidden") {
      where += where ? ` AND v.hidden_at IS NOT NULL` : `WHERE v.hidden_at IS NOT NULL`;
    }
	    if (cursorCreatedAt && cursorId) {
	      if (sort === "views") {
	        if (cursorViewCount === null) {
	          badCursor(reply);
	          return;
	        }
	        params.push(cursorViewCount, cursorCreatedAt, cursorId);
	        where += where
	          ? ` AND (v.view_count, v.created_at, v.id) < ($${params.length - 2}::int, $${params.length - 1}::timestamptz, $${params.length}::uuid)`
	          : `WHERE (v.view_count, v.created_at, v.id) < ($${params.length - 2}::int, $${params.length - 1}::timestamptz, $${params.length}::uuid)`;
	      } else {
	        params.push(cursorCreatedAt, cursorId);
	        where += where
	          ? ` AND (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`
	          : `WHERE (v.created_at, v.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
	      }
	    }
	    params.push(limit);

		    const { rows } = await deps.pool.query<
		      VideoListRow & {
		        hidden_at: Date | null;
		        publish_request_status: string;
		        publish_requested_at: Date | null;
		        publish_request_note: string | null;
		      }
		    >(
		      `
		        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
	                 v.publish_request_status, v.publish_requested_at, v.publish_request_note,
	                 COALESCE(lc.like_count, 0)::int AS like_count,
	                 v.hidden_at,
		               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
		               COALESCE(vt.tags, '{}') as tags,
               u.id as creator_user_id,
	               u.display_name as creator_display_name,
	               u.avatar_bucket as creator_avatar_bucket,
	               u.avatar_object_key as creator_avatar_object_key,
	               u.avatar_content_type as creator_avatar_content_type
	        FROM videos v
	        LEFT JOIN video_thumbnails t ON t.video_id = v.id
	        LEFT JOIN LATERAL (
	          SELECT array_agg(tag ORDER BY tag) AS tags
	          FROM video_tags vt
	          WHERE vt.video_id = v.id
	        ) vt ON TRUE
          LEFT JOIN LATERAL (
            SELECT COUNT(*) AS like_count
            FROM video_likes vl
            WHERE vl.video_id = v.id
          ) lc ON TRUE
		        LEFT JOIN users u ON u.id = v.created_by_user_id
		        ${where}
	        ORDER BY ${
	          sort === "views"
	            ? "v.view_count DESC, v.created_at DESC, v.id DESC"
	            : "v.created_at DESC, v.id DESC"
	        }
	        LIMIT $${params.length} + 1
	      `,
	      params
	    );

	    const page = rows.slice(0, limit);
	    const last = rows.length > limit ? page[page.length - 1] : null;
		    const nextCursor = last
		      ? encodeCursor({
		          v: 1,
		          t: "videos_admin",
		          createdAt: last.created_at.toISOString(),
		          id: last.id,
		          sort,
		          viewCount: sort === "views" ? last.view_count : undefined,
		          status,
		          publishRequestStatus: publishRequestStatus ?? undefined,
	            moderation: moderation === "all" ? undefined : moderation,
		          q: q ?? undefined
		        })
		      : null;

		    const baseItems = await Promise.all(page.map((r) => buildVideoListItem(r)));
	      const items = baseItems.map((it, idx) => ({
	        ...it,
	        hiddenAt: page[idx].hidden_at ? page[idx].hidden_at.toISOString() : null,
	        publishRequestStatus: page[idx].publish_request_status,
	        publishRequestedAt: page[idx].publish_requested_at,
	        publishRequestNote: page[idx].publish_request_note
	      }));
	
		    return { items, videos: items, nextCursor };
		  });

		  app.get("/v1/videos/:videoId", async (req, reply) => {
		    const { videoId } = videoIdParamsSchema.parse(req.params);
		    const viewer = await authenticate(req.headers as Record<string, unknown>);
		    const { rows } = await deps.pool.query<VideoListRow & { hidden_at: Date | null }>(
	      `
		        SELECT v.id, v.title, v.description, v.status, v.created_at, v.published_at, v.view_count,
                   COALESCE(lc.like_count, 0)::int AS like_count,
                   v.hidden_at,
	               t.bucket as thumb_bucket, t.object_key as thumb_object_key, t.content_type as thumb_content_type,
	               COALESCE(vt.tags, '{}') as tags,
               u.id as creator_user_id,
	               u.display_name as creator_display_name,
	               u.avatar_bucket as creator_avatar_bucket,
	               u.avatar_object_key as creator_avatar_object_key,
	               u.avatar_content_type as creator_avatar_content_type
	        FROM videos v
	        LEFT JOIN video_thumbnails t ON t.video_id = v.id
        LEFT JOIN LATERAL (
          SELECT array_agg(tag ORDER BY tag) AS tags
          FROM video_tags vt
          WHERE vt.video_id = v.id
        ) vt ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS like_count
          FROM video_likes vl
          WHERE vl.video_id = v.id
        ) lc ON TRUE
	        LEFT JOIN users u ON u.id = v.created_by_user_id
	        WHERE v.id = $1
	        LIMIT 1
	      `,
	      [videoId]
	    );
	    const row = rows[0];
	    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });
	    if (row.hidden_at && !viewer?.isAdmin) return reply.code(404).send({ error: "NOT_FOUND" });

	    const [{ rows: tagRows }, base] = await Promise.all([
	      deps.pool.query<{ tag: string }>(`SELECT tag FROM video_tags WHERE video_id = $1 ORDER BY tag ASC`, [videoId]),
	      buildVideoListItem(row)
	    ]);

        let likedByMe: boolean | undefined = undefined;
        if (viewer) {
          const { rowCount } = await deps.pool.query(
            `SELECT 1 FROM video_likes WHERE user_id = $1 AND video_id = $2 LIMIT 1`,
            [viewer.userId, videoId]
          );
          likedByMe = Boolean(rowCount);
        }

		    return { ...base, tags: tagRows.map((r) => r.tag), likedByMe };
		  });

		  app.post("/v1/videos/:videoId/views", async (req, reply) => {
		    const { videoId } = videoIdParamsSchema.parse(req.params);

		    const user = await authenticate(req.headers as Record<string, unknown>);
		    const viewerKey = (() => {
		      if (user) return `user:${user.userId}`;
		      const viewerId = readHeader(req.headers as Record<string, unknown>, "x-viewer-id").trim();
		      if (!viewerId) return null;
		      const parsed = z.string().uuid().safeParse(viewerId);
		      if (!parsed.success) return null;
		      return `anon:${parsed.data}`;
		    })();

		    if (!viewerKey) {
		      const raw = readHeader(req.headers as Record<string, unknown>, "x-viewer-id").trim();
		      if (!raw) return reply.code(400).send({ error: "VIEWER_ID_REQUIRED" });
		      return reply.code(400).send({ error: "INVALID_VIEWER_ID" });
		    }

		    const { rows } = await deps.pool.query<{ video_id: string | null; counted: boolean; view_count: number }>(
		      `
		        WITH target AS (
		          SELECT id
		          FROM videos
		          WHERE id = $1 AND status = 'published' AND hidden_at IS NULL
		          LIMIT 1
		        ),
		        upsert AS (
		          INSERT INTO video_view_dedup (video_id, viewer_key, last_viewed_at)
		          SELECT id, $2, now()
		          FROM target
		          ON CONFLICT (video_id, viewer_key) DO UPDATE
		            SET last_viewed_at = EXCLUDED.last_viewed_at
		            WHERE video_view_dedup.last_viewed_at < now() - interval '5 minutes'
		          RETURNING 1
		        ),
		        inc AS (
		          UPDATE videos v
		          SET view_count = v.view_count + 1, updated_at = now()
		          WHERE v.id = (SELECT id FROM target) AND EXISTS (SELECT 1 FROM upsert)
		          RETURNING view_count
		        ),
		        current AS (
		          SELECT v.view_count AS view_count
		          FROM videos v
		          WHERE v.id = (SELECT id FROM target)
		          LIMIT 1
		        )
		        SELECT
		          (SELECT id FROM target) AS video_id,
		          EXISTS (SELECT 1 FROM upsert) AS counted,
		          COALESCE((SELECT view_count FROM inc), (SELECT view_count FROM current), 0) AS view_count
		      `,
		      [videoId, viewerKey]
		    );
		    const row = rows[0];
		    if (!row?.video_id) return reply.code(404).send({ error: "NOT_FOUND" });

		    return reply.code(200).send({ ok: true, counted: row.counted, viewCount: row.view_count });
		  });

	  app.get("/v1/videos/:videoId/playback-url", async (req, reply) => {
	    const { videoId } = videoIdParamsSchema.parse(req.params);
	    const viewer = await authenticate(req.headers as Record<string, unknown>);

	    const { rows: vRows } = await deps.pool.query<{ hidden_at: Date | null }>(
	      `SELECT hidden_at FROM videos WHERE id = $1 LIMIT 1`,
	      [videoId]
	    );
	    const v = vRows[0];
	    if (!v) return reply.code(404).send({ error: "NOT_FOUND" });
	    if (v.hidden_at && !viewer?.isAdmin) return reply.code(404).send({ error: "NOT_FOUND" });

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

  app.get("/v1/videos/:videoId/download-url", async (req, reply) => {
    const { videoId } = videoIdParamsSchema.parse(req.params);
    const viewer = await authenticate(req.headers as Record<string, unknown>);

    const { rows: vRows } = await deps.pool.query<{ hidden_at: Date | null }>(
      `SELECT hidden_at FROM videos WHERE id = $1 LIMIT 1`,
      [videoId]
    );
    const v = vRows[0];
    if (!v) return reply.code(404).send({ error: "NOT_FOUND" });
    if (v.hidden_at && !viewer?.isAdmin) return reply.code(404).send({ error: "NOT_FOUND" });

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
    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

    const exists = await objectExists(deps.s3.internal, row.bucket, row.object_key);
    if (!exists) return reply.code(409).send({ error: "OBJECT_MISSING" });

    const signed = await presignGet(deps.s3.public, {
      bucket: row.bucket,
      key: row.object_key,
      responseContentType: row.content_type || "video/mp4",
      responseContentDisposition: "attachment",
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

	  // Iter-2 (F018): creator-initiated publish/unpublish requests (admin approved).
	  app.post("/v1/me/videos/:videoId/request-publish", async (req, reply) => {
	    const user = await requireUser(req.headers as Record<string, unknown>, reply);
	    if (!user) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);

	    const { rows } = await deps.pool.query<{ created_by_user_id: string | null }>(
	      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
	      [videoId]
	    );
	    const row = rows[0];
	    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });
	    if (!user.isAdmin && row.created_by_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

	    await deps.pool.query(
	      `
	        UPDATE videos
	        SET publish_request_status = 'publish_requested',
	            publish_requested_at = now(),
	            publish_request_note = NULL,
	            updated_at = now()
	        WHERE id = $1
	      `,
	      [videoId]
	    );

	    return reply.code(200).send({ ok: true });
	  });

		  app.post("/v1/me/videos/:videoId/request-unpublish", async (req, reply) => {
		    const user = await requireUser(req.headers as Record<string, unknown>, reply);
		    if (!user) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);

	    const { rows } = await deps.pool.query<{ created_by_user_id: string | null }>(
	      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
	      [videoId]
	    );
	    const row = rows[0];
	    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });
	    if (!user.isAdmin && row.created_by_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

	    await deps.pool.query(
	      `
	        UPDATE videos
	        SET publish_request_status = 'unpublish_requested',
	            publish_requested_at = now(),
	            publish_request_note = NULL,
	            updated_at = now()
	        WHERE id = $1
	      `,
	      [videoId]
	    );

		    return reply.code(200).send({ ok: true });
		  });

		  // Iter-2 (F019): captions (WebVTT) upload + list.
		  const captionsUploadUrlBodySchema = z.object({
		    lang: z.string().trim().min(1).max(32),
		    label: z.string().trim().min(1).max(100).optional(),
		    contentType: z
		      .string()
		      .trim()
		      .transform((s) => s.toLowerCase())
		      .refine((s) => s === "text/vtt", { message: "UNSUPPORTED_MEDIA_TYPE" })
		  });

		  app.post("/v1/me/videos/:videoId/captions/upload-url", async (req, reply) => {
		    const user = await requireUser(req.headers as Record<string, unknown>, reply);
		    if (!user) return;

		    const { videoId } = videoIdParamsSchema.parse(req.params);
		    const body = captionsUploadUrlBodySchema.parse(req.body ?? {});

		    const { rows } = await deps.pool.query<{ created_by_user_id: string | null }>(
		      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
		      [videoId]
		    );
		    const row = rows[0];
		    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });
		    if (!user.isAdmin && row.created_by_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

		    const uploadId = randomUUID();
		    const bucket = deps.config.s3BucketVideos;
		    const objectKey = `captions/${videoId}/${uploadId}.vtt`;
		    const contentType = "text/vtt";

		    await deps.pool.query(
		      `
		        INSERT INTO video_caption_uploads (id, video_id, created_by_user_id, lang, label, bucket, object_key, content_type)
		        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		      `,
		      [uploadId, videoId, user.userId, body.lang.trim(), body.label?.trim() ?? null, bucket, objectKey, contentType]
		    );

		    const signed = await presignPut(deps.s3.public, {
		      bucket,
		      key: objectKey,
		      contentType,
		      expiresInSeconds: 15 * 60
		    });

		    return reply.code(200).send({
		      uploadId,
		      url: signed.url,
		      expiresAt: signed.expiresAt,
		      bucket,
		      objectKey,
		      method: "PUT"
		    });
		  });

		  app.post("/v1/me/videos/:videoId/captions/upload-complete", async (req, reply) => {
		    const user = await requireUser(req.headers as Record<string, unknown>, reply);
		    if (!user) return;

		    const { videoId } = videoIdParamsSchema.parse(req.params);
		    const body = z.object({ uploadId: z.string().uuid() }).parse(req.body ?? {});

		    const { rows: videoRows } = await deps.pool.query<{ created_by_user_id: string | null }>(
		      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
		      [videoId]
		    );
		    const video = videoRows[0];
		    if (!video) return reply.code(404).send({ error: "NOT_FOUND" });
		    if (!user.isAdmin && video.created_by_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

		    const { rows } = await deps.pool.query<{
		      id: string;
		      lang: string;
		      label: string | null;
		      bucket: string;
		      object_key: string;
		      content_type: string;
		      completed_at: Date | null;
		    }>(
		      `
		        SELECT id, lang, label, bucket, object_key, content_type, completed_at
		        FROM video_caption_uploads
		        WHERE id = $1 AND video_id = $2
		        LIMIT 1
		      `,
		      [body.uploadId, videoId]
		    );
		    const upload = rows[0];
		    if (!upload) return reply.code(404).send({ error: "UPLOAD_NOT_FOUND" });

		    const exists = await objectExists(deps.s3.internal, upload.bucket, upload.object_key);
		    if (!exists) return reply.code(409).send({ error: "OBJECT_MISSING" });

		    await deps.pool.query("BEGIN");
		    try {
		      await deps.pool.query(`UPDATE video_caption_uploads SET completed_at = now() WHERE id = $1 AND completed_at IS NULL`, [
		        upload.id
		      ]);
		      await deps.pool.query(
		        `
		          INSERT INTO video_captions (video_id, lang, label, bucket, object_key, content_type)
		          VALUES ($1, $2, $3, $4, $5, $6)
		          ON CONFLICT (video_id, lang) DO UPDATE
		          SET label = EXCLUDED.label,
		              bucket = EXCLUDED.bucket,
		              object_key = EXCLUDED.object_key,
		              content_type = EXCLUDED.content_type,
		              updated_at = now()
		        `,
		        [videoId, upload.lang, upload.label, upload.bucket, upload.object_key, upload.content_type]
		      );
		      await deps.pool.query("COMMIT");
		    } catch (err) {
		      await deps.pool.query("ROLLBACK");
		      throw err;
		    }

		    return reply.code(200).send({ ok: true });
		  });

		  // Iter-3 (F033): public chapters (published-only; owner/admin override).
		  app.get("/v1/videos/:videoId/chapters", async (req, reply) => {
		    const { videoId } = videoIdParamsSchema.parse(req.params);
		    const viewer = await authenticate(req.headers as Record<string, unknown>);

		    const { rows: videoRows } = await deps.pool.query<{ status: string; created_by_user_id: string | null; hidden_at: Date | null }>(
		      `SELECT status, created_by_user_id, hidden_at FROM videos WHERE id = $1 LIMIT 1`,
		      [videoId]
		    );
		    const video = videoRows[0];
		    if (!video) return reply.code(404).send({ error: "NOT_FOUND" });
		    if (video.hidden_at && !viewer?.isAdmin) return reply.code(404).send({ error: "NOT_FOUND" });

		    const canRead = video.status === "published" || Boolean(viewer && (viewer.isAdmin || viewer.userId === video.created_by_user_id));
		    if (!canRead) return reply.code(404).send({ error: "NOT_FOUND" });

		    const { rows } = await deps.pool.query<{ t_seconds: number; title: string }>(
		      `
		        SELECT t_seconds, title
		        FROM video_chapters
		        WHERE video_id = $1
		        ORDER BY t_seconds ASC
		      `,
		      [videoId]
		    );

		    const items = rows.map((r) => ({ tSeconds: r.t_seconds, title: r.title }));
		    return reply.code(200).send({ items });
		  });

			  app.get("/v1/videos/:videoId/captions", async (req, reply) => {
			    const { videoId } = videoIdParamsSchema.parse(req.params);
			    const viewer = await authenticate(req.headers as Record<string, unknown>);

		    const { rows: videoRows } = await deps.pool.query<{ status: string; created_by_user_id: string | null; hidden_at: Date | null }>(
		      `SELECT status, created_by_user_id, hidden_at FROM videos WHERE id = $1 LIMIT 1`,
		      [videoId]
		    );
		    const video = videoRows[0];
		    if (!video) return reply.code(404).send({ error: "NOT_FOUND" });
		    if (video.hidden_at && !viewer?.isAdmin) return reply.code(404).send({ error: "NOT_FOUND" });

		    const canRead = video.status === "published" || Boolean(viewer && (viewer.isAdmin || viewer.userId === video.created_by_user_id));
		    if (!canRead) return reply.code(404).send({ error: "NOT_FOUND" });

		    const { rows } = await deps.pool.query<{ lang: string; label: string | null; bucket: string; object_key: string; content_type: string }>(
		      `
		        SELECT lang, label, bucket, object_key, content_type
		        FROM video_captions
		        WHERE video_id = $1
		        ORDER BY lang ASC
		      `,
		      [videoId]
		    );

		    const items = await Promise.all(
		      rows.map(async (r) => {
		        const signed = await presignGet(deps.s3.public, {
		          bucket: r.bucket,
		          key: r.object_key,
		          responseContentType: r.content_type || "text/vtt",
		          expiresInSeconds: 60 * 60
		        });
		        return { lang: r.lang, label: r.label, url: signed.url, expiresAt: signed.expiresAt };
		      })
		    );

			    return reply.code(200).send({ items });
			  });

			  // Iter-10 (F144): set thumbnail from storyboard frame (owner-only).
			  const thumbnailFromStoryboardBodySchema = z
			    .object({
			      tSeconds: z.coerce.number().int().nonnegative()
			    })
			    .passthrough();

			  app.post("/v1/me/videos/:videoId/thumbnail/from-storyboard", async (req, reply) => {
			    const user = await requireUser(req.headers as Record<string, unknown>, reply);
			    if (!user) return;

			    const { videoId } = videoIdParamsSchema.parse(req.params);
			    const body = thumbnailFromStoryboardBodySchema.parse(req.body ?? {});

			    const { rows: videoRows } = await deps.pool.query<{ created_by_user_id: string | null }>(
			      `SELECT created_by_user_id FROM videos WHERE id = $1 LIMIT 1`,
			      [videoId]
			    );
			    const video = videoRows[0];
			    if (!video) return reply.code(404).send({ error: "NOT_FOUND" });
			    if (video.created_by_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

			    const { rows: sbRows } = await deps.pool.query<{ bucket: string; object_key: string; content_type: string }>(
			      `
			        SELECT bucket, object_key, content_type
			        FROM video_storyboard_items
			        WHERE video_id = $1 AND t_seconds = $2
			        LIMIT 1
			      `,
			      [videoId, body.tSeconds]
			    );
			    const sb = sbRows[0];
			    if (!sb) return reply.code(400).send({ error: "BAD_REQUEST", message: "STORYBOARD_FRAME_NOT_FOUND" });

			    await deps.pool.query(
			      `
			        INSERT INTO video_thumbnails (video_id, bucket, object_key, content_type, created_at, updated_at)
			        VALUES ($1, $2, $3, $4, now(), now())
			        ON CONFLICT (video_id) DO UPDATE
			        SET bucket = EXCLUDED.bucket,
			            object_key = EXCLUDED.object_key,
			            content_type = EXCLUDED.content_type,
			            updated_at = now()
			      `,
			      [videoId, sb.bucket, sb.object_key, sb.content_type || "image/jpeg"]
			    );

			    const thumbnailUrl = await buildThumbnailUrl({
			      bucket: sb.bucket,
			      objectKey: sb.object_key,
			      contentType: sb.content_type
			    });

			    return reply.code(200).send({ ok: true, thumbnailUrl });
			  });

			  // Iter-2 (F021): storyboard endpoint (gracefully empty when not ready).
			  app.get("/v1/videos/:videoId/storyboard", async (req, reply) => {
			    const { videoId } = videoIdParamsSchema.parse(req.params);
		    const viewer = await authenticate(req.headers as Record<string, unknown>);

		    const { rows: vRows } = await deps.pool.query<{ hidden_at: Date | null }>(
		      `SELECT hidden_at FROM videos WHERE id = $1 LIMIT 1`,
		      [videoId]
		    );
		    const v = vRows[0];
		    if (!v) return reply.code(404).send({ error: "NOT_FOUND" });
		    if (v.hidden_at && !viewer?.isAdmin) return reply.code(404).send({ error: "NOT_FOUND" });

		    const { rows: sbRows } = await deps.pool.query<{ interval_seconds: number; width: number; height: number }>(
		      `
		        SELECT interval_seconds, width, height
		        FROM video_storyboards
		        WHERE video_id = $1
		        LIMIT 1
		      `,
		      [videoId]
		    );
		    const sb = sbRows[0] ?? null;
		    if (!sb) return reply.code(200).send({ intervalSeconds: 10, width: 160, height: 90, items: [] });

		    const { rows: itemRows } = await deps.pool.query<{ t_seconds: number; bucket: string; object_key: string; content_type: string }>(
		      `
		        SELECT t_seconds, bucket, object_key, content_type
		        FROM video_storyboard_items
		        WHERE video_id = $1
		        ORDER BY t_seconds ASC
		      `,
		      [videoId]
		    );

		    const items = await Promise.all(
		      itemRows.map(async (r) => {
		        const signed = await presignGet(deps.s3.public, {
		          bucket: r.bucket,
		          key: r.object_key,
		          responseContentType: r.content_type || "image/jpeg",
		          expiresInSeconds: 60 * 60
		        });
		        return { t: r.t_seconds, url: signed.url, expiresAt: signed.expiresAt };
		      })
		    );

		    return reply.code(200).send({
		      intervalSeconds: sb.interval_seconds,
		      width: sb.width,
		      height: sb.height,
		      items
		    });
		  });

			  app.post("/v1/videos/:videoId/publish", async (req, reply) => {
			    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

			    const { videoId } = videoIdParamsSchema.parse(req.params);

		    const { rows } = await deps.pool.query<{ id: string; status: string }>(
		      `
		        UPDATE videos
		        SET status = 'published', published_at = COALESCE(published_at, now()), updated_at = now()
		        WHERE id = $1
		        RETURNING id, status
		      `,
		      [videoId]
		    );
	    const row = rows[0];
	    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

	    await insertAdminAuditLog({
	      headers: req.headers as Record<string, unknown>,
	      action: "video.publish",
	      targetType: "video",
	      targetId: videoId
	    });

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

	  // Iter-4 (F060): moderation hide/unhide for videos.
	  const adminVideoHideBodySchema = z
	    .object({
	      reason: z.string().trim().min(1).max(500).optional()
	    })
	    .passthrough();

	  app.post("/v1/admin/videos/:videoId/hide", async (req, reply) => {
	    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);
	    const body = adminVideoHideBodySchema.parse(req.body ?? {});
	    const reason = body.reason?.trim() || null;

	    const { rows } = await deps.pool.query<{ id: string }>(
	      `
	        UPDATE videos
	        SET hidden_at = now(), hidden_reason = $2::text, updated_at = now()
	        WHERE id = $1 AND hidden_at IS NULL
	        RETURNING id
	      `,
	      [videoId, reason]
	    );
	    const row = rows[0];
	    if (!row) {
	      const { rowCount } = await deps.pool.query(`SELECT 1 FROM videos WHERE id = $1 LIMIT 1`, [videoId]);
	      if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
	      return reply.code(200).send({ ok: true });
	    }

	    await insertAdminAuditLog({
	      headers: req.headers as Record<string, unknown>,
	      action: "video.hide",
	      targetType: "video",
	      targetId: videoId,
	      meta: reason ? { reason } : undefined
	    });

	    return reply.code(200).send({ ok: true });
	  });

	  app.post("/v1/admin/videos/:videoId/unhide", async (req, reply) => {
	    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);

	    const { rows } = await deps.pool.query<{ id: string }>(
	      `
	        UPDATE videos
	        SET hidden_at = NULL, hidden_reason = NULL, updated_at = now()
	        WHERE id = $1 AND hidden_at IS NOT NULL
	        RETURNING id
	      `,
	      [videoId]
	    );
	    const row = rows[0];
	    if (!row) {
	      const { rowCount } = await deps.pool.query(`SELECT 1 FROM videos WHERE id = $1 LIMIT 1`, [videoId]);
	      if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
	      return reply.code(200).send({ ok: true });
	    }

	    await insertAdminAuditLog({
	      headers: req.headers as Record<string, unknown>,
	      action: "video.unhide",
	      targetType: "video",
	      targetId: videoId
	    });

	    return reply.code(200).send({ ok: true });
	  });

	  app.post("/v1/admin/videos/:videoId/approve-publish-request", async (req, reply) => {
	    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);

	    const { rows } = await deps.pool.query<{ publish_request_status: string }>(
	      `SELECT publish_request_status FROM videos WHERE id = $1 LIMIT 1`,
	      [videoId]
	    );
	    const row = rows[0];
	    if (!row) return reply.code(404).send({ error: "NOT_FOUND" });

	    const prs = row.publish_request_status;
	    if (prs !== "publish_requested" && prs !== "unpublish_requested") {
	      return reply.code(409).send({ error: "NO_PENDING_REQUEST" });
	    }

	    if (prs === "publish_requested") {
	      await deps.pool.query(
	        `
	          UPDATE videos
	          SET status = 'published',
	              published_at = COALESCE(published_at, now()),
	              publish_request_status = 'approved',
	              publish_requested_at = NULL,
	              publish_request_note = NULL,
	              updated_at = now()
	          WHERE id = $1
	        `,
	        [videoId]
	      );
	    } else {
	      await deps.pool.query(
	        `
	          UPDATE videos
	          SET status = 'ready',
	              publish_request_status = 'approved',
	              publish_requested_at = NULL,
	              publish_request_note = NULL,
	              updated_at = now()
	          WHERE id = $1
	        `,
	        [videoId]
	      );
	    }

	    await insertAdminAuditLog({
	      headers: req.headers as Record<string, unknown>,
	      action: "publish_request.approve",
	      targetType: "video",
	      targetId: videoId,
	      meta: { request: prs }
	    });

	    return reply.code(200).send({ ok: true });
	  });

	  app.post("/v1/admin/videos/:videoId/reject-publish-request", async (req, reply) => {
	    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);
	    const body = z.object({ reason: z.string().trim().min(1).max(2000).optional() }).parse(req.body ?? {});

	    const { rowCount } = await deps.pool.query(`SELECT 1 FROM videos WHERE id = $1 LIMIT 1`, [videoId]);
	    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });

	    await deps.pool.query(
	      `
	        UPDATE videos
	        SET publish_request_status = 'rejected',
	            publish_requested_at = NULL,
	            publish_request_note = $2,
	            updated_at = now()
	        WHERE id = $1
	      `,
	      [videoId, body.reason?.trim() ?? null]
	    );

	    await insertAdminAuditLog({
	      headers: req.headers as Record<string, unknown>,
	      action: "publish_request.reject",
	      targetType: "video",
	      targetId: videoId,
	      meta: { reason: body.reason?.trim() ?? null }
	    });

	    return reply.code(200).send({ ok: true });
	  });

		  app.post("/v1/admin/videos/:videoId/unpublish", async (req, reply) => {
		    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);
	    const { rowCount } = await deps.pool.query(
	      `UPDATE videos SET status = 'ready', updated_at = now() WHERE id = $1`,
	      [videoId]
	    );
	    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });

	    await insertAdminAuditLog({
	      headers: req.headers as Record<string, unknown>,
	      action: "video.unpublish",
	      targetType: "video",
	      targetId: videoId
	    });

		    return { videoId, status: "ready" };
		  });

	  app.patch("/v1/admin/videos/:videoId", async (req, reply) => {
	    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);
	    const body = videoTagsPatchBodySchema.parse(req.body ?? {});
	    const tags = dedupeTags(body.tags);

	    const { rowCount } = await deps.pool.query(`SELECT 1 FROM videos WHERE id = $1 LIMIT 1`, [videoId]);
	    if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });

	    await deps.pool.query("BEGIN");
	    try {
	      await deps.pool.query(`DELETE FROM video_tags WHERE video_id = $1`, [videoId]);
	      if (tags.length) {
	        await deps.pool.query(`INSERT INTO video_tags (video_id, tag) SELECT $1, unnest($2::text[])`, [videoId, tags]);
	      }
	      await deps.pool.query(`UPDATE videos SET updated_at = now() WHERE id = $1`, [videoId]);
	      await deps.pool.query("COMMIT");
	    } catch (err) {
	      await deps.pool.query("ROLLBACK");
	      throw err;
	    }

	    return reply.code(200).send({ ok: true, videoId, tags });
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

	    if (user.isAdmin) {
	      await insertAdminAuditLog({
	        headers: req.headers as Record<string, unknown>,
	        action: "video.delete",
	        targetType: "video",
	        targetId: videoId
	      });
	    }

	    return reply.code(204).send();
	  });

	  app.delete("/v1/admin/videos/:videoId", async (req, reply) => {
	    if (!(await requireAdmin(req.headers as Record<string, unknown>, reply))) return;

	    const { videoId } = videoIdParamsSchema.parse(req.params);
	    const deleted = await deleteVideoById(videoId);
	    if (!deleted) return reply.code(404).send({ error: "NOT_FOUND" });

	    await insertAdminAuditLog({
	      headers: req.headers as Record<string, unknown>,
	      action: "video.delete",
	      targetType: "video",
	      targetId: videoId
	    });

	    return reply.code(204).send();
	  });

  return app;
}
