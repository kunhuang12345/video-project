import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";

import type { Config } from "./config.js";
import { decodeCursor, encodeCursor, parseLimit } from "./cursor.js";
import type { S3Clients } from "./s3.js";
import { presignGet } from "./s3.js";

export type RouteDeps = {
  pool: pg.Pool;
  s3: S3Clients;
  config: Config;
};

export type AuthUser = {
  userId: string;
  email: string;
  isAdmin: boolean;
};

export type AuthHooks = {
  requireUser: (
    req: { headers: Record<string, unknown> },
    reply: { code: (c: number) => any; send: (p: any) => any }
  ) => Promise<AuthUser | null>;
  requireAdmin: (
    req: { headers: Record<string, unknown> },
    reply: { code: (c: number) => any; send: (p: any) => any }
  ) => Promise<AuthUser | null>;
  authenticate?: (req: { headers: Record<string, unknown> }) => Promise<AuthUser | null>;
};

function badCursor(reply: { code: (c: number) => any; send: (p: any) => any }): void {
  reply.code(400).send({ error: "BAD_CURSOR" });
}

const groupIdParamsSchema = z.object({ groupId: z.string().uuid() });
const groupVideoParamsSchema = z.object({ groupId: z.string().uuid(), videoId: z.string().uuid() });
const userIdParamsSchema = z.object({ userId: z.string().uuid() });
const groupVisibilitySchema = z.enum(["private", "unlisted", "public"]);
const groupDescriptionSchema = z.string().trim().max(2000);

function normalizeQ(raw: string | undefined): string | null {
  const q = raw?.trim();
  return q ? q : null;
}

async function likeCountsByVideoId(pool: pg.Pool, videoIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!videoIds.length) return map;
  const { rows } = await pool.query<{ video_id: string; c: number }>(
    `
      SELECT video_id, COUNT(*)::int AS c
      FROM video_likes
      WHERE video_id = ANY($1::uuid[])
      GROUP BY video_id
    `,
    [videoIds]
  );
  for (const r of rows) map.set(r.video_id, r.c);
  return map;
}

async function likedSetByVideoId(pool: pg.Pool, userId: string, videoIds: string[]): Promise<Set<string>> {
  if (!videoIds.length) return new Set();
  const { rows } = await pool.query<{ video_id: string }>(
    `
      SELECT video_id
      FROM video_likes
      WHERE user_id = $1 AND video_id = ANY($2::uuid[])
    `,
    [userId, videoIds]
  );
  return new Set(rows.map((r) => r.video_id));
}

async function signThumbnailUrl(
  deps: RouteDeps,
  row: { bucket: string; object_key: string; content_type: string | null } | null
): Promise<string | null> {
  if (!row) return null;
  const signed = await presignGet(deps.s3.public, {
    bucket: row.bucket,
    key: row.object_key,
    responseContentType: row.content_type || "image/jpeg",
    expiresInSeconds: 60 * 60
  });
  return signed.url;
}

export function registerPhase7Routes(app: FastifyInstance, deps: RouteDeps, auth: AuthHooks): void {
  // -----------------------------
  // Owner: /v1/me/groups*
  // -----------------------------

  const meGroupsListQuerySchema = z
    .object({
      limit: z.unknown().optional(),
      cursor: z.string().min(1).optional(),
      q: z.string().trim().min(1).max(200).optional()
    })
    .passthrough();

  app.get("/v1/me/groups", async (req, reply) => {
    const user = await auth.requireUser(req, reply);
    if (!user) return;

    const query = meGroupsListQuerySchema.parse(req.query ?? {});
    const q = normalizeQ(query.q);
    const limit = parseLimit(query.limit, 50);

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
      if (!decoded || decoded.t !== "groups_me" || decoded.q !== (q ?? undefined)) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [user.userId];
    let where = `WHERE g.owner_user_id = $1`;
    if (q) {
      params.push(`%${q}%`);
      where += ` AND g.name ILIKE $${params.length}`;
    }
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += ` AND (g.created_at, g.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit + 1);

	    const { rows } = await deps.pool.query<{
	      id: string;
	      name: string;
	      description: string;
	      visibility: string;
	      created_at: Date;
	      video_count: number;
	      cover_bucket: string | null;
	      cover_object_key: string | null;
      cover_content_type: string | null;
    }>(
      `
	        SELECT
	          g.id,
	          g.name,
	          g.description,
	          g.visibility,
	          g.created_at,
	          COALESCE(vc.video_count, 0)::int AS video_count,
	          COALESCE(vt_selected.bucket, vt_fallback.bucket) AS cover_bucket,
          COALESCE(vt_selected.object_key, vt_fallback.object_key) AS cover_object_key,
          COALESCE(vt_selected.content_type, vt_fallback.content_type) AS cover_content_type
        FROM groups g
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS video_count
          FROM group_videos gv
          WHERE gv.group_id = g.id
        ) vc ON TRUE
        LEFT JOIN LATERAL (
          SELECT v.id AS cover_video_id
          FROM group_videos gv
          JOIN videos v ON v.id = gv.video_id
          WHERE gv.group_id = g.id AND g.cover_video_id IS NOT NULL AND v.id = g.cover_video_id
          LIMIT 1
        ) selected_cover ON TRUE
        LEFT JOIN video_thumbnails vt_selected ON vt_selected.video_id = selected_cover.cover_video_id
        LEFT JOIN LATERAL (
          SELECT v.id AS cover_video_id
          FROM group_videos gv
          JOIN videos v ON v.id = gv.video_id
          WHERE gv.group_id = g.id AND v.status = 'published'
          ORDER BY gv.created_at ASC, v.id ASC
          LIMIT 1
        ) fallback_cover ON TRUE
        LEFT JOIN video_thumbnails vt_fallback ON vt_fallback.video_id = fallback_cover.cover_video_id
        ${where}
        ORDER BY g.created_at DESC, g.id DESC
        LIMIT $${params.length}
      `,
      params
    );

	    const page = rows.slice(0, limit);
	    const last = rows.length > limit ? page[page.length - 1] : null;
	    const nextCursor = last
      ? encodeCursor({ v: 1, t: "groups_me", createdAt: last.created_at.toISOString(), id: last.id, q: q ?? undefined })
      : null;

    const items = await Promise.all(
	      page.map(async (r) => ({
	        groupId: r.id,
	        name: r.name,
	        description: r.description,
	        visibility: r.visibility,
	        videoCount: r.video_count,
	        coverThumbnailUrl: await signThumbnailUrl(
	          deps,
          r.cover_bucket && r.cover_object_key
            ? { bucket: r.cover_bucket, object_key: r.cover_object_key, content_type: r.cover_content_type }
            : null
        )
      }))
    );

    return { items, groups: items, nextCursor };
  });

  app.post("/v1/me/groups", async (req, reply) => {
    const user = await auth.requireUser(req, reply);
    if (!user) return;

	    const body = z
	      .object({
	        name: z.string().trim().min(1).max(200),
	        description: groupDescriptionSchema.optional(),
	        visibility: groupVisibilitySchema.optional()
	      })
	      .parse(req.body ?? {});
	    const groupId = randomUUID();

	    await deps.pool.query(
	      `
	        INSERT INTO groups (id, owner_user_id, name, description, visibility)
	        VALUES ($1, $2, $3, $4, $5)
	      `,
	      [groupId, user.userId, body.name.trim(), body.description?.trim() ?? "", body.visibility ?? "private"]
	    );

	    return { groupId, name: body.name.trim(), description: body.description?.trim() ?? "", visibility: body.visibility ?? "private" };
	  });

  app.patch("/v1/me/groups/:groupId", async (req, reply) => {
    const user = await auth.requireUser(req, reply);
    if (!user) return;

	    const { groupId } = groupIdParamsSchema.parse(req.params);
	    const body = z
	      .object({
	        name: z.string().trim().min(1).max(200).optional(),
	        description: groupDescriptionSchema.optional(),
	        visibility: groupVisibilitySchema.optional(),
	        coverVideoId: z.string().uuid().nullable().optional()
	      })
	      .parse(req.body ?? {});

    const { rows } = await deps.pool.query<{ owner_user_id: string }>(`SELECT owner_user_id FROM groups WHERE id = $1 LIMIT 1`, [
      groupId
    ]);
    const g = rows[0];
    if (!g) return reply.code(404).send({ error: "NOT_FOUND" });
    if (g.owner_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

	    if (body.name === undefined && body.description === undefined && body.visibility === undefined && body.coverVideoId === undefined) {
	      return reply.code(400).send({ error: "BAD_REQUEST" });
	    }

    if (body.coverVideoId !== undefined && body.coverVideoId !== null) {
      const { rowCount } = await deps.pool.query(
        `SELECT 1 FROM group_videos WHERE group_id = $1 AND video_id = $2 LIMIT 1`,
        [groupId, body.coverVideoId]
      );
      if (!rowCount) return reply.code(400).send({ error: "BAD_REQUEST" });
    }

    const params: Array<string | null> = [groupId];
    const sets: string[] = ["updated_at = now()"];
    if (body.name !== undefined) {
      params.push(body.name?.trim() ?? null);
      sets.push(`name = $${params.length}::text`);
    }
	    if (body.visibility !== undefined) {
	      params.push(body.visibility);
	      sets.push(`visibility = $${params.length}::text`);
	    }
	    if (body.description !== undefined) {
	      params.push(body.description.trim());
	      sets.push(`description = $${params.length}::text`);
	    }
	    if (body.coverVideoId !== undefined) {
	      params.push(body.coverVideoId);
	      sets.push(`cover_video_id = $${params.length}::uuid`);
	    }

	    const { rows: updatedRows } = await deps.pool.query<{ name: string; description: string; visibility: string }>(
	      `
	        UPDATE groups
	        SET ${sets.join(", ")}
	        WHERE id = $1
	        RETURNING name, description, visibility
	      `,
	      params
	    );
    const updated = updatedRows[0];
    if (!updated) return reply.code(404).send({ error: "NOT_FOUND" });

	    return reply.code(200).send({ ok: true, groupId, name: updated.name, description: updated.description, visibility: updated.visibility });
	  });

  // Iter-6 (F088): duplicate playlist (copy metadata + videos)
  app.post("/v1/me/groups/:groupId/duplicate", async (req, reply) => {
    const user = await auth.requireUser(req, reply);
    if (!user) return;

    const { groupId } = groupIdParamsSchema.parse(req.params);

    await deps.pool.query("BEGIN");
    try {
      const { rows } = await deps.pool.query<{
        name: string;
        description: string;
        visibility: string;
        cover_video_id: string | null;
        hidden_at: Date | null;
        hidden_reason: string | null;
      }>(
        `
          SELECT name, description, visibility, cover_video_id, hidden_at, hidden_reason
          FROM groups
          WHERE id = $1 AND owner_user_id = $2
          LIMIT 1
        `,
        [groupId, user.userId]
      );
      const g = rows[0];
      if (!g) {
        await deps.pool.query("ROLLBACK");
        return reply.code(404).send({ error: "NOT_FOUND" });
      }

      const newGroupId = randomUUID();
      await deps.pool.query(
        `
          INSERT INTO groups (id, owner_user_id, name, description, visibility, cover_video_id, hidden_at, hidden_reason)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `,
        [newGroupId, user.userId, g.name, g.description, g.visibility, g.cover_video_id, g.hidden_at, g.hidden_reason]
      );

      await deps.pool.query(
        `
          INSERT INTO group_videos (group_id, video_id, position)
          SELECT $1, gv.video_id, gv.position
          FROM group_videos gv
          WHERE gv.group_id = $2
        `,
        [newGroupId, groupId]
      );

      await deps.pool.query("COMMIT");
      return reply.code(200).send({ groupId: newGroupId });
    } catch (err) {
      await deps.pool.query("ROLLBACK");
      throw err;
    }
  });

  app.delete("/v1/me/groups/:groupId", async (req, reply) => {
    const user = await auth.requireUser(req, reply);
    if (!user) return;

    const { groupId } = groupIdParamsSchema.parse(req.params);

    const { rows } = await deps.pool.query<{ owner_user_id: string }>(`SELECT owner_user_id FROM groups WHERE id = $1 LIMIT 1`, [
      groupId
    ]);
    const g = rows[0];
    if (!g) return reply.code(404).send({ error: "NOT_FOUND" });
    if (g.owner_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

    await deps.pool.query(`DELETE FROM groups WHERE id = $1`, [groupId]);
    return { ok: true };
  });

  app.put("/v1/me/groups/:groupId/videos/:videoId", async (req, reply) => {
    const user = await auth.requireUser(req, reply);
    if (!user) return;

    const { groupId, videoId } = groupVideoParamsSchema.parse(req.params);

    const { rows: groupRows } = await deps.pool.query<{ owner_user_id: string }>(
      `SELECT owner_user_id FROM groups WHERE id = $1 LIMIT 1`,
      [groupId]
    );
    const g = groupRows[0];
    if (!g) return reply.code(404).send({ error: "NOT_FOUND" });
    if (g.owner_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

    const { rows: videoRows } = await deps.pool.query<{ created_by_user_id: string | null; status: string }>(
      `SELECT created_by_user_id, status FROM videos WHERE id = $1 LIMIT 1`,
      [videoId]
    );
    const v = videoRows[0];
    if (!v) return reply.code(404).send({ error: "NOT_FOUND" });

    const isOwner = v.created_by_user_id === user.userId;
    const isPublished = v.status === "published";
    if (!isOwner && !isPublished) return reply.code(403).send({ error: "FORBIDDEN" });

    await deps.pool.query(
      `
        INSERT INTO group_videos (group_id, video_id, position)
        VALUES (
          $1,
          $2,
          (SELECT COALESCE(MAX(position), -1) + 1 FROM group_videos WHERE group_id = $1)
        )
        ON CONFLICT (group_id, video_id) DO NOTHING
      `,
      [groupId, videoId]
    );

    return { ok: true };
  });

  app.delete("/v1/me/groups/:groupId/videos/:videoId", async (req, reply) => {
    const user = await auth.requireUser(req, reply);
    if (!user) return;

    const { groupId, videoId } = groupVideoParamsSchema.parse(req.params);

    const { rows: groupRows } = await deps.pool.query<{ owner_user_id: string }>(
      `SELECT owner_user_id FROM groups WHERE id = $1 LIMIT 1`,
      [groupId]
    );
    const g = groupRows[0];
    if (!g) return reply.code(404).send({ error: "NOT_FOUND" });
    if (g.owner_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

    await deps.pool.query(`DELETE FROM group_videos WHERE group_id = $1 AND video_id = $2`, [groupId, videoId]);
    return { ok: true };
  });

  const groupVideosListQuerySchema = z
    .object({
      limit: z.unknown().optional(),
      cursor: z.string().min(1).optional()
    })
    .passthrough();

  app.get("/v1/me/groups/:groupId/videos", async (req, reply) => {
    const user = await auth.requireUser(req, reply);
    if (!user) return;

    const { groupId } = groupIdParamsSchema.parse(req.params);
    const query = groupVideosListQuerySchema.parse(req.query ?? {});
    const limit = parseLimit(query.limit, 50);

    const { rows: groupRows } = await deps.pool.query<{ owner_user_id: string; name: string }>(
      `SELECT owner_user_id, name FROM groups WHERE id = $1 LIMIT 1`,
      [groupId]
    );
    const g = groupRows[0];
    if (!g) return reply.code(404).send({ error: "NOT_FOUND" });
    if (g.owner_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

    let cursorPosition: number | null = null;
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
      if (!decoded || decoded.t !== "group_videos_me" || decoded.groupId !== groupId) {
        badCursor(reply);
        return;
      }
      const rawPos =
        decoded && typeof decoded === "object" && "position" in decoded ? (decoded as { position?: unknown }).position : undefined;
      if (typeof rawPos !== "number") {
        badCursor(reply);
        return;
      }
      cursorPosition = rawPos;
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [groupId];
    let where = `WHERE gv.group_id = $1`;
    if (cursorPosition !== null && cursorCreatedAt && cursorId) {
      params.push(cursorPosition, cursorCreatedAt, cursorId);
      where += ` AND (gv.position > $2::int OR (gv.position = $2::int AND (gv.created_at, gv.video_id) < ($3::timestamptz, $4::uuid)))`;
    }
    params.push(limit + 1);

    const { rows } = await deps.pool.query<{
      video_id: string;
      title: string;
      description: string;
      status: string;
      created_at: Date;
      gv_created_at: Date;
      gv_position: number;
      thumb_bucket: string | null;
      thumb_object_key: string | null;
      thumb_content_type: string | null;
    }>(
      `
        SELECT
          v.id AS video_id,
          v.title,
          v.description,
          v.status,
          v.created_at,
          gv.created_at AS gv_created_at,
          gv.position AS gv_position,
          vt.bucket AS thumb_bucket,
          vt.object_key AS thumb_object_key,
          vt.content_type AS thumb_content_type
        FROM group_videos gv
        JOIN videos v ON v.id = gv.video_id
        LEFT JOIN video_thumbnails vt ON vt.video_id = v.id
        ${where}
        ORDER BY gv.position ASC, gv.created_at DESC, gv.video_id DESC
        LIMIT $${params.length}
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({
          v: 1,
          t: "group_videos_me",
          position: last.gv_position,
          createdAt: last.gv_created_at.toISOString(),
          id: last.video_id,
          groupId
        })
	      : null;

	    const videoIds = page.map((r) => r.video_id);
	    const [likeCounts, likedSet] = await Promise.all([
	      likeCountsByVideoId(deps.pool, videoIds),
	      likedSetByVideoId(deps.pool, user.userId, videoIds)
	    ]);

	    const items = await Promise.all(
	      page.map(async (r) => ({
	        videoId: r.video_id,
	        title: r.title,
	        description: r.description,
	        status: r.status,
	        createdAt: r.created_at,
	        publishedAt: null,
	        likeCount: likeCounts.get(r.video_id) ?? 0,
	        likedByMe: likedSet.has(r.video_id),
	        thumbnailUrl: await signThumbnailUrl(
	          deps,
	          r.thumb_bucket && r.thumb_object_key
	            ? { bucket: r.thumb_bucket, object_key: r.thumb_object_key, content_type: r.thumb_content_type }
	            : null
	        )
	      }))
	    );

    return { items, videos: items, nextCursor, name: g.name };
  });

  // Iter-2 (F016): reorder videos within a group (owner-only).
  app.patch("/v1/me/groups/:groupId/videos/order", async (req, reply) => {
    const user = await auth.requireUser(req, reply);
    if (!user) return;

    const { groupId } = groupIdParamsSchema.parse(req.params);
    const body = z.object({ orderedVideoIds: z.array(z.string().uuid()).min(1).max(1000) }).parse(req.body ?? {});

    const ids = body.orderedVideoIds;
    const idSet = new Set(ids);
    if (idSet.size !== ids.length) return reply.code(400).send({ error: "BAD_REQUEST" });

    const { rows: groupRows } = await deps.pool.query<{ owner_user_id: string }>(`SELECT owner_user_id FROM groups WHERE id = $1 LIMIT 1`, [
      groupId
    ]);
    const g = groupRows[0];
    if (!g) return reply.code(404).send({ error: "NOT_FOUND" });
    if (g.owner_user_id !== user.userId) return reply.code(403).send({ error: "FORBIDDEN" });

    const { rows: memberRows } = await deps.pool.query<{ video_id: string }>(`SELECT video_id FROM group_videos WHERE group_id = $1`, [
      groupId
    ]);
    const members = memberRows.map((r) => r.video_id);
    if (members.length !== ids.length) return reply.code(400).send({ error: "BAD_REQUEST" });

    const memberSet = new Set(members);
    for (const id of ids) {
      if (!memberSet.has(id)) return reply.code(400).send({ error: "BAD_REQUEST" });
    }

    await deps.pool.query("BEGIN");
    try {
      await deps.pool.query(
        `
          UPDATE group_videos gv
          SET position = v.pos
          FROM (
            SELECT (ord - 1)::int AS pos, video_id
            FROM unnest($1::uuid[]) WITH ORDINALITY AS t(video_id, ord)
          ) v
          WHERE gv.group_id = $2 AND gv.video_id = v.video_id
        `,
        [ids, groupId]
      );
      await deps.pool.query("COMMIT");
    } catch (err) {
      await deps.pool.query("ROLLBACK");
      throw err;
    }

    return reply.code(200).send({ ok: true });
  });

  // -----------------------------
  // Public: /v1/groups*
  // -----------------------------

  const publicGroupsListQuerySchema = z
    .object({
      limit: z.unknown().optional(),
      cursor: z.string().min(1).optional(),
      q: z.string().trim().min(1).max(200).optional()
    })
    .passthrough();

  app.get("/v1/groups", async (req, reply) => {
    const query = publicGroupsListQuerySchema.parse(req.query ?? {});
    const q = normalizeQ(query.q);
    const limit = parseLimit(query.limit, 50);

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
      if (!decoded || decoded.t !== "groups_public" || decoded.q !== (q ?? undefined)) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [];
    let where = `WHERE g.visibility = 'public' AND g.hidden_at IS NULL AND EXISTS (
      SELECT 1
      FROM group_videos gvx
      JOIN videos vx ON vx.id = gvx.video_id
      WHERE gvx.group_id = g.id AND vx.status = 'published' AND vx.hidden_at IS NULL
    )`;
    if (q) {
      params.push(`%${q}%`);
      where += ` AND g.name ILIKE $${params.length}`;
    }
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += ` AND (g.created_at, g.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit + 1);

    const { rows } = await deps.pool.query<{
      id: string;
      name: string;
      created_at: Date;
      published_count: number;
      cover_bucket: string | null;
      cover_object_key: string | null;
      cover_content_type: string | null;
    }>(
      `
        SELECT
          g.id,
          g.name,
          g.created_at,
          pub.published_count::int AS published_count,
          COALESCE(vt_selected.bucket, vt_fallback.bucket) AS cover_bucket,
          COALESCE(vt_selected.object_key, vt_fallback.object_key) AS cover_object_key,
          COALESCE(vt_selected.content_type, vt_fallback.content_type) AS cover_content_type
        FROM groups g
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
        ${where}
        ORDER BY g.created_at DESC, g.id DESC
        LIMIT $${params.length}
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({ v: 1, t: "groups_public", createdAt: last.created_at.toISOString(), id: last.id, q: q ?? undefined })
      : null;

    const items = await Promise.all(
      page.map(async (r) => ({
        groupId: r.id,
        name: r.name,
        videoCount: r.published_count,
        coverThumbnailUrl: await signThumbnailUrl(
          deps,
          r.cover_bucket && r.cover_object_key
            ? { bucket: r.cover_bucket, object_key: r.cover_object_key, content_type: r.cover_content_type }
            : null
        )
      }))
    );

    return { items, groups: items, nextCursor };
  });

  // Iter-10 (F142): list a user's public playlists (public groups) with q + cursor binding.
  app.get("/v1/users/:userId/groups", async (req, reply) => {
    const { userId } = userIdParamsSchema.parse(req.params);

    const query = publicGroupsListQuerySchema.parse(req.query ?? {});
    const q = normalizeQ(query.q);
    const limit = parseLimit(query.limit, 50);

    const { rowCount: userExists } = await deps.pool.query(`SELECT 1 FROM users WHERE id = $1 LIMIT 1`, [userId]);
    if (!userExists) return reply.code(404).send({ error: "NOT_FOUND" });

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
      if (!decoded || decoded.t !== "groups_user_public" || decoded.userId !== userId || decoded.q !== (q ?? undefined)) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [userId];
    let where = `
      WHERE g.owner_user_id = $1
        AND g.visibility = 'public'
        AND g.hidden_at IS NULL
        AND EXISTS (
          SELECT 1
          FROM group_videos gvx
          JOIN videos vx ON vx.id = gvx.video_id
          WHERE gvx.group_id = g.id AND vx.status = 'published' AND vx.hidden_at IS NULL
        )
    `;
    if (q) {
      params.push(`%${q}%`);
      where += ` AND g.name ILIKE $${params.length}`;
    }
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += ` AND (g.created_at, g.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit + 1);

    const { rows } = await deps.pool.query<{
      id: string;
      name: string;
      created_at: Date;
      published_count: number;
      cover_bucket: string | null;
      cover_object_key: string | null;
      cover_content_type: string | null;
    }>(
      `
        SELECT
          g.id,
          g.name,
          g.created_at,
          pub.published_count::int AS published_count,
          COALESCE(vt_selected.bucket, vt_fallback.bucket) AS cover_bucket,
          COALESCE(vt_selected.object_key, vt_fallback.object_key) AS cover_object_key,
          COALESCE(vt_selected.content_type, vt_fallback.content_type) AS cover_content_type
        FROM groups g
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
        ${where}
        ORDER BY g.created_at DESC, g.id DESC
        LIMIT $${params.length}
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({ v: 1, t: "groups_user_public", createdAt: last.created_at.toISOString(), id: last.id, userId, q: q ?? undefined })
      : null;

    const items = await Promise.all(
      page.map(async (r) => ({
        groupId: r.id,
        name: r.name,
        videoCount: r.published_count,
        coverThumbnailUrl: await signThumbnailUrl(
          deps,
          r.cover_bucket && r.cover_object_key
            ? { bucket: r.cover_bucket, object_key: r.cover_object_key, content_type: r.cover_content_type }
            : null
        )
      }))
    );

    return reply.code(200).send({ items, groups: items, nextCursor });
  });

  const publicGroupVideosQuerySchema = z
    .object({
      limit: z.unknown().optional(),
      cursor: z.string().min(1).optional()
    })
    .passthrough();

  app.get("/v1/groups/:groupId", async (req, reply) => {
    const { groupId } = groupIdParamsSchema.parse(req.params);
    const query = publicGroupVideosQuerySchema.parse(req.query ?? {});
    const limit = parseLimit(query.limit, 50);
    const viewer = auth.authenticate ? await auth.authenticate(req) : null;

    const { rows: groupRows } = await deps.pool.query<{
      id: string;
      name: string;
      description: string;
      visibility: string;
      hidden_at: Date | null;
    }>(
      `SELECT id, name, description, visibility, hidden_at FROM groups WHERE id = $1 LIMIT 1`,
      [groupId]
    );
    const g = groupRows[0];
    if (!g) return reply.code(404).send({ error: "NOT_FOUND" });
    if (g.hidden_at) return reply.code(404).send({ error: "NOT_FOUND" });
    if (g.visibility !== "public" && g.visibility !== "unlisted") return reply.code(404).send({ error: "NOT_FOUND" });

    // Public visibility lock: 0 published => 404.
    const { rows: countRows } = await deps.pool.query<{ c: number }>(
      `
        SELECT COUNT(*)::int AS c
        FROM group_videos gv
        JOIN videos v ON v.id = gv.video_id
        WHERE gv.group_id = $1 AND v.status = 'published' AND v.hidden_at IS NULL
      `,
      [groupId]
    );
    if (!countRows[0] || countRows[0].c <= 0) return reply.code(404).send({ error: "NOT_FOUND" });

    let cursorPosition: number | null = null;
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
      if (!decoded || decoded.t !== "group_videos_public" || decoded.groupId !== groupId) {
        badCursor(reply);
        return;
      }
      const rawPos =
        decoded && typeof decoded === "object" && "position" in decoded ? (decoded as { position?: unknown }).position : undefined;
      if (typeof rawPos !== "number") {
        badCursor(reply);
        return;
      }
      cursorPosition = rawPos;
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [groupId];
    let where = `WHERE gv.group_id = $1 AND v.status = 'published' AND v.hidden_at IS NULL`;
    if (cursorPosition !== null && cursorCreatedAt && cursorId) {
      params.push(cursorPosition, cursorCreatedAt, cursorId);
      where += ` AND (gv.position > $2::int OR (gv.position = $2::int AND (gv.created_at, v.id) < ($3::timestamptz, $4::uuid)))`;
    }
    params.push(limit + 1);

    const { rows } = await deps.pool.query<{
      video_id: string;
      title: string;
      description: string;
      status: string;
      created_at: Date;
      gv_created_at: Date;
      gv_position: number;
      thumb_bucket: string | null;
      thumb_object_key: string | null;
      thumb_content_type: string | null;
    }>(
      `
        SELECT
          v.id AS video_id,
          v.title,
          v.description,
          v.status,
          v.created_at,
          gv.created_at AS gv_created_at,
          gv.position AS gv_position,
          vt.bucket AS thumb_bucket,
          vt.object_key AS thumb_object_key,
          vt.content_type AS thumb_content_type
        FROM group_videos gv
        JOIN videos v ON v.id = gv.video_id
        LEFT JOIN video_thumbnails vt ON vt.video_id = v.id
        ${where}
        ORDER BY gv.position ASC, gv.created_at DESC, v.id DESC
        LIMIT $${params.length}
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({
          v: 1,
          t: "group_videos_public",
          position: last.gv_position,
          createdAt: last.gv_created_at.toISOString(),
          id: last.video_id,
          groupId
        })
      : null;

    const videoIds = page.map((r) => r.video_id);
    const likeCounts = await likeCountsByVideoId(deps.pool, videoIds);
    const likedSet = viewer ? await likedSetByVideoId(deps.pool, viewer.userId, videoIds) : new Set<string>();

    const items = await Promise.all(
      page.map(async (r) => ({
        videoId: r.video_id,
        title: r.title,
        description: r.description,
        status: r.status,
        createdAt: r.created_at,
        publishedAt: null,
        likeCount: likeCounts.get(r.video_id) ?? 0,
        likedByMe: viewer ? likedSet.has(r.video_id) : undefined,
        thumbnailUrl: await signThumbnailUrl(
          deps,
          r.thumb_bucket && r.thumb_object_key
            ? { bucket: r.thumb_bucket, object_key: r.thumb_object_key, content_type: r.thumb_content_type }
            : null
        )
      }))
    );

    return { items, videos: items, nextCursor, name: g.name, description: g.description };
  });

  // -----------------------------
  // Admin: groups + publish-all + bulk video ops
  // -----------------------------

  const adminGroupsListQuerySchema = z
    .object({
      limit: z.unknown().optional(),
      cursor: z.string().min(1).optional(),
      q: z.string().trim().min(1).max(200).optional(),
      ownerEmail: z.string().trim().min(1).max(320).optional()
    })
    .passthrough();

  app.get("/v1/admin/groups", async (req, reply) => {
    const admin = await auth.requireAdmin(req, reply);
    if (!admin) return;

    const query = adminGroupsListQuerySchema.parse(req.query ?? {});
    const q = normalizeQ(query.q);
    const ownerEmail = normalizeQ(query.ownerEmail);
    const limit = parseLimit(query.limit, 50);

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
      if (!decoded || decoded.t !== "groups_admin" || decoded.q !== (q ?? undefined) || decoded.ownerEmail !== (ownerEmail ?? undefined)) {
        badCursor(reply);
        return;
      }
      cursorCreatedAt = decoded.createdAt;
      cursorId = decoded.id;
    }

    const params: Array<string | number> = [];
    let where = `WHERE 1=1`;
    if (q) {
      params.push(`%${q}%`);
      where += ` AND g.name ILIKE $${params.length}`;
    }
    if (ownerEmail) {
      params.push(ownerEmail.toLowerCase());
      where += ` AND u.email = $${params.length}`;
    }
    if (cursorCreatedAt && cursorId) {
      params.push(cursorCreatedAt, cursorId);
      where += ` AND (g.created_at, g.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
    }
    params.push(limit + 1);

    const { rows } = await deps.pool.query<{
      id: string;
      name: string;
      visibility: string;
      hidden_at: Date | null;
      created_at: Date;
      owner_email: string;
      video_count: number;
      published_count: number;
    }>(
      `
        SELECT
          g.id,
          g.name,
          g.visibility,
          g.hidden_at,
          g.created_at,
          u.email AS owner_email,
          COALESCE(allc.video_count, 0)::int AS video_count,
          COALESCE(pubc.published_count, 0)::int AS published_count
        FROM groups g
        JOIN users u ON u.id = g.owner_user_id
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS video_count
          FROM group_videos gv
          WHERE gv.group_id = g.id
        ) allc ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS published_count
          FROM group_videos gv
          JOIN videos v ON v.id = gv.video_id
          WHERE gv.group_id = g.id AND v.status = 'published'
        ) pubc ON TRUE
        ${where}
        ORDER BY g.created_at DESC, g.id DESC
        LIMIT $${params.length}
      `,
      params
    );

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    const nextCursor = last
      ? encodeCursor({
          v: 1,
          t: "groups_admin",
          createdAt: last.created_at.toISOString(),
          id: last.id,
          q: q ?? undefined,
          ownerEmail: ownerEmail ?? undefined
        })
      : null;

    const items = page.map((r) => ({
      groupId: r.id,
      name: r.name,
      visibility: r.visibility,
      hiddenAt: r.hidden_at ? r.hidden_at.toISOString() : null,
      ownerEmail: r.owner_email,
      videoCount: r.video_count,
      publishedCount: r.published_count
    }));

    return { items, groups: items, nextCursor };
  });

  // Iter-4 (F060): moderation hide/unhide for groups.
  const adminHideBodySchema = z
    .object({
      reason: z.string().trim().min(1).max(500).optional()
    })
    .passthrough();

  app.post("/v1/admin/groups/:groupId/hide", async (req, reply) => {
    const admin = await auth.requireAdmin(req, reply);
    if (!admin) return;

    const { groupId } = groupIdParamsSchema.parse(req.params);
    const body = adminHideBodySchema.parse(req.body ?? {});
    const reason = body.reason?.trim() || null;

    const { rows } = await deps.pool.query<{ id: string }>(
      `
        UPDATE groups
        SET hidden_at = now(), hidden_reason = $2::text, updated_at = now()
        WHERE id = $1 AND hidden_at IS NULL
        RETURNING id
      `,
      [groupId, reason]
    );
    const row = rows[0];
    if (!row) {
      const { rowCount } = await deps.pool.query(`SELECT 1 FROM groups WHERE id = $1 LIMIT 1`, [groupId]);
      if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
      return reply.code(200).send({ ok: true });
    }

    return reply.code(200).send({ ok: true });
  });

  app.post("/v1/admin/groups/:groupId/unhide", async (req, reply) => {
    const admin = await auth.requireAdmin(req, reply);
    if (!admin) return;

    const { groupId } = groupIdParamsSchema.parse(req.params);

    const { rows } = await deps.pool.query<{ id: string }>(
      `
        UPDATE groups
        SET hidden_at = NULL, hidden_reason = NULL, updated_at = now()
        WHERE id = $1 AND hidden_at IS NOT NULL
        RETURNING id
      `,
      [groupId]
    );
    const row = rows[0];
    if (!row) {
      const { rowCount } = await deps.pool.query(`SELECT 1 FROM groups WHERE id = $1 LIMIT 1`, [groupId]);
      if (!rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
      return reply.code(200).send({ ok: true });
    }

    return reply.code(200).send({ ok: true });
  });

  app.post("/v1/admin/groups/:groupId/publish-all", async (req, reply) => {
    const admin = await auth.requireAdmin(req, reply);
    if (!admin) return;

    const { groupId } = groupIdParamsSchema.parse(req.params);

    const { rows: groupRows } = await deps.pool.query<{ id: string }>(`SELECT id FROM groups WHERE id = $1 LIMIT 1`, [groupId]);
    if (!groupRows[0]) return reply.code(404).send({ error: "NOT_FOUND" });

    await deps.pool.query("BEGIN");
    try {
      const { rows: counts } = await deps.pool.query<{
        total: number;
        ready: number;
        published: number;
      }>(
        `
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE v.status = 'ready')::int AS ready,
            COUNT(*) FILTER (WHERE v.status = 'published')::int AS published
          FROM group_videos gv
          JOIN videos v ON v.id = gv.video_id
          WHERE gv.group_id = $1
        `,
        [groupId]
      );
      const c = counts[0] ?? { total: 0, ready: 0, published: 0 };

      const { rowCount } = await deps.pool.query(
        `
          UPDATE videos v
          SET status = 'published', updated_at = now()
          FROM group_videos gv
          WHERE gv.group_id = $1
            AND gv.video_id = v.id
            AND v.status = 'ready'
        `,
        [groupId]
      );

      await deps.pool.query("COMMIT");

      const publishedNow = rowCount ?? 0;
      const alreadyPublished = c.published;
      const skipped = c.total - c.ready - c.published;

      return {
        ok: true,
        counts: {
          totalInGroup: c.total,
          publishedNow,
          alreadyPublished,
          skipped
        }
      };
    } catch (err) {
      await deps.pool.query("ROLLBACK");
      throw err;
    }
  });

  const bulkBodySchema = z.object({
    videoIds: z.array(z.string().uuid()).min(1).max(1000)
  });

  async function bulkUpdateStatus(statusFrom: string[] | null, statusTo: string, ids: string[]): Promise<{ matched: number; updated: number }> {
    const { rows: matchedRows } = await deps.pool.query<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM videos WHERE id = ANY($1::uuid[])`,
      [ids]
    );
    const matched = matchedRows[0]?.c ?? 0;

    const cond = statusFrom ? `AND status = ANY($2::text[])` : "";
    const params: unknown[] = statusFrom ? [ids, statusFrom] : [ids];
    const toParamIndex = params.length + 1;
    params.push(statusTo);

    const { rowCount } = await deps.pool.query(
      `
        UPDATE videos
        SET status = $${toParamIndex}::text, updated_at = now()
        WHERE id = ANY($1::uuid[])
        ${cond}
      `,
      params
    );

    return { matched, updated: rowCount ?? 0 };
  }

  app.post("/v1/admin/videos/bulk-publish", async (req, reply) => {
    const admin = await auth.requireAdmin(req, reply);
    if (!admin) return;

    const body = bulkBodySchema.parse(req.body ?? {});
    const ids = Array.from(new Set(body.videoIds));
    const { matched, updated } = await bulkUpdateStatus(null, "published", ids);
    const notFound = ids.length - matched;
    const skipped = matched - updated;
    return { ok: true, counts: { requested: ids.length, matched, updated, skipped, notFound } };
  });

  app.post("/v1/admin/videos/bulk-unpublish", async (req, reply) => {
    const admin = await auth.requireAdmin(req, reply);
    if (!admin) return;

    const body = bulkBodySchema.parse(req.body ?? {});
    const ids = Array.from(new Set(body.videoIds));
    const { matched, updated } = await bulkUpdateStatus(["published"], "ready", ids);
    const notFound = ids.length - matched;
    const skipped = matched - updated;
    return { ok: true, counts: { requested: ids.length, matched, updated, skipped, notFound } };
  });

  app.post("/v1/admin/videos/bulk-delete", async (req, reply) => {
    const admin = await auth.requireAdmin(req, reply);
    if (!admin) return;

    const body = bulkBodySchema.parse(req.body ?? {});
    const ids = Array.from(new Set(body.videoIds));

    const { rows: matchedRows } = await deps.pool.query<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM videos WHERE id = ANY($1::uuid[])`,
      [ids]
    );
    const matched = matchedRows[0]?.c ?? 0;

    const { rowCount } = await deps.pool.query(`DELETE FROM videos WHERE id = ANY($1::uuid[])`, [ids]);
    const deleted = rowCount ?? 0;
    const notFound = ids.length - matched;
    const skipped = matched - deleted;
    return { ok: true, counts: { requested: ids.length, matched, updated: deleted, skipped, notFound } };
  });
}
