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
    CREATE TABLE IF NOT EXISTS videos (
      id uuid PRIMARY KEY,
      title text NOT NULL,
      description text NOT NULL DEFAULT '',
      status text NOT NULL,
      created_by_user_id uuid NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS created_by_user_id uuid NULL;`);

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
      created_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz NULL
    );
  `);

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

  await pool.query(`CREATE INDEX IF NOT EXISTS video_uploads_video_id_idx ON video_uploads(video_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS videos_created_at_idx ON videos(created_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS videos_status_idx ON videos(status);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS users_email_idx ON users(email);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS sessions_token_hash_idx ON sessions(token_hash);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS videos_created_by_user_id_idx ON videos(created_by_user_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS groups_owner_created_idx ON groups(owner_user_id, created_at DESC, id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS group_videos_group_created_idx ON group_videos(group_id, created_at DESC, video_id DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS group_videos_video_id_idx ON group_videos(video_id);`);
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
        INSERT INTO videos (id, title, description, status, created_by_user_id)
        VALUES ($1, $2, $3, 'published', $4)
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
