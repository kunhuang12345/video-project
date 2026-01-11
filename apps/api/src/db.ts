import pg from "pg";

export type Db = {
  pool: pg.Pool;
  close: () => Promise<void>;
};

export function createDb(databaseUrl: string): Db {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  return {
    pool,
    close: () => pool.end()
  };
}

export async function migrate(pool: pg.Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY,
      email text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      is_admin boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name text NULL;`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_bucket text NULL;`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_object_key text NULL;`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_content_type text NULL;`);
  // Iter-7 (F104): featured playlist pinned on channel
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS featured_playlist_id uuid NULL;`);
  // Iter-6 (F082): channel banner storage pointers
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS banner_bucket text NULL;`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS banner_object_key text NULL;`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS banner_content_type text NULL;`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash text NOT NULL UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz NULL
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS invite_codes (
      code text PRIMARY KEY,
      max_uses integer NOT NULL,
      used_uses integer NOT NULL DEFAULT 0,
      created_by_user_id uuid NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS avatar_uploads (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bucket text NOT NULL,
      object_key text NOT NULL,
      content_type text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz NULL
    );
  `);

  // Iter-6 (F082): banner uploads (similar to avatar uploads)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS banner_uploads (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bucket text NOT NULL,
      object_key text NOT NULL,
      content_type text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz NULL
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS videos (
      id uuid PRIMARY KEY,
      title text NOT NULL,
      description text NOT NULL DEFAULT '',
      status text NOT NULL,
      created_by_user_id uuid NULL,
      published_at timestamptz NULL,
      deleted_at timestamptz NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS created_by_user_id uuid NULL;`);
  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS published_at timestamptz NULL;`);
  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0;`);
  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS deleted_at timestamptz NULL;`);
  await pool.query(`UPDATE videos SET published_at = created_at WHERE status = 'published' AND published_at IS NULL;`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_tags (
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      tag text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (video_id, tag)
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_view_dedup (
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      viewer_key text NOT NULL,
      last_viewed_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (video_id, viewer_key)
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS watch_later (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, video_id)
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS watch_progress (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      position_seconds integer NOT NULL,
      duration_seconds integer NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, video_id)
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_files (
      video_id uuid PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
      bucket text NOT NULL,
      object_key text NOT NULL,
      content_type text NOT NULL DEFAULT 'video/mp4',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_thumbnails (
      video_id uuid PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
      bucket text NOT NULL,
      object_key text NOT NULL,
      content_type text NOT NULL DEFAULT 'image/jpeg',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_uploads (
      id uuid PRIMARY KEY,
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      bucket text NOT NULL,
      object_key text NOT NULL,
      content_type text NOT NULL DEFAULT 'video/mp4',
      created_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz NULL
    );
  `);

  await pool.query(`ALTER TABLE video_uploads ADD COLUMN IF NOT EXISTS content_type text NOT NULL DEFAULT 'video/mp4';`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS groups (
      id uuid PRIMARY KEY,
      owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS group_videos (
      group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (group_id, video_id)
    );
  `);

  // Iter-2 (F016): group ordering
  await pool.query(`ALTER TABLE group_videos ADD COLUMN IF NOT EXISTS position integer NOT NULL DEFAULT 0;`);

  // Iter-2 (F017): group cover selection
  await pool.query(`ALTER TABLE groups ADD COLUMN IF NOT EXISTS cover_video_id uuid NULL;`);

  // Iter-2 (F018): publish request flow
  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS publish_request_status text NOT NULL DEFAULT 'none';`);
  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS publish_requested_at timestamptz NULL;`);
  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS publish_request_note text NULL;`);

  // Iter-2 (F019): captions
  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_captions (
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      lang text NOT NULL,
      label text NULL,
      bucket text NOT NULL,
      object_key text NOT NULL,
      content_type text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (video_id, lang)
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_caption_uploads (
      id uuid PRIMARY KEY,
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      created_by_user_id uuid NULL REFERENCES users(id) ON DELETE SET NULL,
      lang text NOT NULL,
      label text NULL,
      bucket text NOT NULL,
      object_key text NOT NULL,
      content_type text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz NULL
    );
  `);

  // Iter-2 (F021): storyboard seek previews
  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_storyboards (
      video_id uuid PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
      interval_seconds integer NOT NULL,
      width integer NOT NULL,
      height integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_storyboard_items (
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      t_seconds integer NOT NULL,
      bucket text NOT NULL,
      object_key text NOT NULL,
      content_type text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (video_id, t_seconds)
    );
  `);

  // Iter-2 (F026): followed tags
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_followed_tags (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tag text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, tag)
    );
  `);

  // Iter-2 (F027): channel profile fields
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text NULL;`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS links_json jsonb NULL;`);

  // Iter-2 (F028): admin audit log
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admin_audit_log (
      id uuid PRIMARY KEY,
      actor_user_id uuid NULL REFERENCES users(id) ON DELETE SET NULL,
      action text NOT NULL,
      target_type text NOT NULL,
      target_id text NULL,
      meta_json jsonb NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  // Iter-3 (F033): structured chapters
  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_chapters (
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      t_seconds integer NOT NULL,
      title text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (video_id, t_seconds)
    );
  `);

  // Iter-3 (F039/F040): featured items curation
  await pool.query(`
    CREATE TABLE IF NOT EXISTS featured_items (
      kind text NOT NULL,
      target_id uuid NOT NULL,
      position integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (kind, target_id)
    );
  `);

  // Iter-4 (F053): playlist visibility
  await pool.query(`ALTER TABLE groups ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'private';`);

  // Iter-4 (F060): moderation hide/unhide (videos + groups)
  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS hidden_at timestamptz NULL;`);
  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS hidden_reason text NULL;`);
  await pool.query(`ALTER TABLE groups ADD COLUMN IF NOT EXISTS hidden_at timestamptz NULL;`);
  await pool.query(`ALTER TABLE groups ADD COLUMN IF NOT EXISTS hidden_reason text NULL;`);

  // Iter-4 (F057/F058): tag bundles
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tag_bundles (
      id uuid PRIMARY KEY,
      title text NOT NULL,
      description text NULL,
      tags text[] NOT NULL,
      position integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  // Iter-4 (F059): featured video on channel
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS featured_video_id uuid NULL;`);

  // Iter-5 (F070): playlist description
  await pool.query(`ALTER TABLE groups ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';`);

  // Iter-5 (F061): video likes
  await pool.query(`
    CREATE TABLE IF NOT EXISTS video_likes (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, video_id)
    );
  `);

  // Iter-5 (F064): user follows
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_follows (
      follower_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      followed_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (follower_user_id, followed_user_id)
    );
  `);
  // Iter-6 (F080/F081): per-follow notification preference
  await pool.query(`ALTER TABLE user_follows ADD COLUMN IF NOT EXISTS notify_enabled boolean NOT NULL DEFAULT true;`);

  // Iter-6 (F076/F077/F078): watch history + pause recording flag
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS history_paused boolean NOT NULL DEFAULT false;`);
  // Iter-6 (F080/F081): notifications watermark (unseen since)
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS notifications_last_seen_at timestamptz NOT NULL DEFAULT now();`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS watch_history_events (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      video_id uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      watched_at timestamptz NOT NULL DEFAULT now(),
      position_seconds integer NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  // Iter-10 (F147): push subscriptions (safe-by-default; requires VAPID config to use).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint text NOT NULL,
      p256dh text NOT NULL,
      auth text NOT NULL,
      enabled boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, endpoint)
    );
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS video_uploads_video_id_idx ON video_uploads(video_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS videos_created_at_idx ON videos(created_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS videos_status_idx ON videos(status);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS users_email_idx ON users(email);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS sessions_token_hash_idx ON sessions(token_hash);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS invite_codes_created_at_idx ON invite_codes(created_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS avatar_uploads_user_id_idx ON avatar_uploads(user_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS videos_created_by_user_id_idx ON videos(created_by_user_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS video_tags_tag_idx ON video_tags(tag);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS video_view_dedup_last_viewed_at_idx ON video_view_dedup(last_viewed_at);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS watch_later_user_id_created_at_idx ON watch_later(user_id, created_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS watch_progress_user_id_updated_at_idx ON watch_progress(user_id, updated_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS groups_owner_created_idx ON groups(owner_user_id, created_at DESC, id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS group_videos_group_created_idx ON group_videos(group_id, created_at DESC, video_id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS group_videos_group_position_idx ON group_videos(group_id, position ASC, created_at DESC, video_id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS group_videos_video_id_idx ON group_videos(video_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS video_captions_video_id_idx ON video_captions(video_id, lang);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS video_caption_uploads_video_id_idx ON video_caption_uploads(video_id, created_at DESC, id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS video_storyboard_items_video_id_idx ON video_storyboard_items(video_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS user_followed_tags_user_created_idx ON user_followed_tags(user_id, created_at DESC, tag ASC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx ON admin_audit_log(created_at DESC, id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS video_chapters_video_id_idx ON video_chapters(video_id, t_seconds ASC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS featured_items_kind_position_idx ON featured_items(kind, position ASC, created_at DESC, target_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS videos_hidden_at_idx ON videos(hidden_at DESC, id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS groups_visibility_created_idx ON groups(visibility, created_at DESC, id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS groups_hidden_at_idx ON groups(hidden_at DESC, id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS tag_bundles_position_idx ON tag_bundles(position ASC, created_at DESC, id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS video_likes_video_created_idx ON video_likes(video_id, created_at DESC, user_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS video_likes_user_created_idx ON video_likes(user_id, created_at DESC, video_id);`);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS user_follows_followed_created_idx ON user_follows(followed_user_id, created_at DESC, follower_user_id);`
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS user_follows_follower_created_idx ON user_follows(follower_user_id, created_at DESC, followed_user_id);`
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS watch_history_events_user_watched_idx ON watch_history_events(user_id, watched_at DESC, id DESC);`
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS watch_history_events_user_video_watched_idx ON watch_history_events(user_id, video_id, watched_at DESC, id DESC);`
  );
  await pool.query(`CREATE INDEX IF NOT EXISTS push_subscriptions_user_id_idx ON push_subscriptions(user_id, created_at DESC, id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS push_subscriptions_user_enabled_idx ON push_subscriptions(user_id, enabled, updated_at DESC, id DESC);`);
}

export async function postgresOk(pool: pg.Pool): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}

export async function videoExists(pool: pg.Pool, videoId: string): Promise<boolean> {
  const { rows } = await pool.query<{ id: string }>(`SELECT id FROM videos WHERE id = $1 LIMIT 1`, [videoId]);
  return Boolean(rows[0]);
}

export async function insertPublishedVideoWithPrimaryFile(
  pool: pg.Pool,
  args: {
    videoId: string;
    title: string;
    description: string;
    createdByUserId?: string | null;
    videoBucket: string;
    videoObjectKey: string;
    videoContentType: string;
    thumbnailBucket: string;
    thumbnailObjectKey: string | null;
    thumbnailContentType: string;
  }
): Promise<void> {
  await pool.query("BEGIN");
  try {
    const inserted = await pool.query<{ id: string }>(
      `
        INSERT INTO videos (id, title, description, status, created_by_user_id, published_at)
        VALUES ($1, $2, $3, 'published', $4, now())
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `,
      [args.videoId, args.title, args.description, args.createdByUserId ?? null]
    );

    if (!inserted.rows[0]) {
      await pool.query("COMMIT");
      return;
    }

    await pool.query(
      `
        INSERT INTO video_files (video_id, bucket, object_key, content_type)
        VALUES ($1, $2, $3, $4)
      `,
      [args.videoId, args.videoBucket, args.videoObjectKey, args.videoContentType]
    );

    if (args.thumbnailObjectKey) {
      await pool.query(
        `
          INSERT INTO video_thumbnails (video_id, bucket, object_key, content_type)
          VALUES ($1, $2, $3, $4)
        `,
        [args.videoId, args.thumbnailBucket, args.thumbnailObjectKey, args.thumbnailContentType]
      );
    }

    await pool.query("COMMIT");
  } catch (err) {
    await pool.query("ROLLBACK");
    throw err;
  }
}
