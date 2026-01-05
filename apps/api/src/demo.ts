import type pg from "pg";
import { normalizeEmail } from "./auth.js";
import type { Config } from "./config.js";
import { insertPublishedVideoWithPrimaryFile, videoExists } from "./db.js";
import type { S3Clients } from "./s3.js";
import { objectExists } from "./s3.js";

export async function seedDemoIfEnabled(pool: pg.Pool, s3: S3Clients, config: Config): Promise<void> {
  if (!config.seedDemo) return;

  const alreadySeeded = await videoExists(pool, config.seedDemoVideoId);
  if (alreadySeeded) return;

  const videoObjectExists = await objectExists(s3.internal, config.s3BucketVideos, config.seedDemoVideoObjectKey);
  if (!videoObjectExists) return;

  let createdByUserId: string | null = null;
  if (config.authBootstrap && config.authBootstrapEmail) {
    const email = normalizeEmail(config.authBootstrapEmail);
    const { rows } = await pool.query<{ id: string }>(`SELECT id FROM users WHERE email = $1 LIMIT 1`, [email]);
    createdByUserId = rows[0]?.id ?? null;
  }

  await insertPublishedVideoWithPrimaryFile(pool, {
    videoId: config.seedDemoVideoId,
    title: config.seedDemoTitle,
    description: "",
    createdByUserId,
    videoBucket: config.s3BucketVideos,
    videoObjectKey: config.seedDemoVideoObjectKey,
    videoContentType: "video/mp4",
    thumbnailBucket: config.s3BucketThumbnails,
    thumbnailObjectKey: config.seedDemoThumbObjectKey,
    thumbnailContentType: "image/jpeg"
  });
}
