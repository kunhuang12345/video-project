import type pg from "pg";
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

  await insertPublishedVideoWithPrimaryFile(pool, {
    videoId: config.seedDemoVideoId,
    title: config.seedDemoTitle,
    description: "",
    videoBucket: config.s3BucketVideos,
    videoObjectKey: config.seedDemoVideoObjectKey,
    videoContentType: "video/mp4",
    thumbnailBucket: config.s3BucketThumbnails,
    thumbnailObjectKey: config.seedDemoThumbObjectKey,
    thumbnailContentType: "image/jpeg"
  });
}
