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
    CREATE TABLE IF NOT EXISTS videos (
      id uuid PRIMARY KEY,
      title text NOT NULL,
      description text NOT NULL DEFAULT '',
      status text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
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
      created_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz NULL
    );
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS video_uploads_video_id_idx ON video_uploads(video_id);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS videos_created_at_idx ON videos(created_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS videos_status_idx ON videos(status);`);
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
        INSERT INTO videos (id, title, description, status)
        VALUES ($1, $2, $3, 'published')
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `,
      [args.videoId, args.title, args.description]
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
