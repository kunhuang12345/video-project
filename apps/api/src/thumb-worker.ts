import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";

import { getConfig } from "./config.js";
import { createDb, migrate } from "./db.js";
import { createS3Clients } from "./s3.js";

type ThumbJob = {
  video_id: string;
  bucket: string;
  object_key: string;
};

const THUMB_WIDTH = 640;
const THUMB_HEIGHT = 360;

const pollIntervalMs = parseEnvInt("THUMB_WORKER_POLL_INTERVAL_MS", 2500);
const idleSleepMs = parseEnvInt("THUMB_WORKER_IDLE_SLEEP_MS", 3000);
const errorSleepMs = parseEnvInt("THUMB_WORKER_ERROR_SLEEP_MS", 5000);

let shouldStop = false;
process.on("SIGTERM", () => {
  shouldStop = true;
});
process.on("SIGINT", () => {
  shouldStop = true;
});

function parseEnvInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function timestampKey(): string {
  return new Date().toISOString().replace(/[-:.TZ]/g, "");
}

async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

async function streamToFile(body: unknown, filePath: string): Promise<void> {
  if (!body) throw new Error("S3_BODY_MISSING");
  const readable = typeof (body as { pipe?: unknown }).pipe === "function" ? (body as Readable) : Readable.from(body as any);
  await pipeline(readable, createWriteStream(filePath));
}

async function runFfmpeg(inputPath: string, outputPath: string, seekSeconds: number, format: "webp" | "jpeg") {
  const vf = `scale=${THUMB_WIDTH}:${THUMB_HEIGHT}:force_original_aspect_ratio=increase,crop=${THUMB_WIDTH}:${THUMB_HEIGHT}`;
  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-ss",
    String(seekSeconds),
    "-i",
    inputPath,
    "-frames:v",
    "1",
    "-vf",
    vf
  ];

  if (format === "webp") {
    args.push("-c:v", "libwebp", "-quality", "80", "-preset", "picture");
  } else {
    args.push("-c:v", "mjpeg", "-q:v", "3");
  }

  args.push(outputPath);

  await new Promise<void>((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) return resolve();
      reject(new Error(`FFMPEG_FAILED (${code}): ${stderr.trim()}`));
    });
  });

  await stat(outputPath);
}

async function generateThumbnail(inputPath: string, workDir: string): Promise<{
  outputPath: string;
  contentType: string;
  ext: string;
  seekSeconds: number;
}> {
  const attempts: Array<{ format: "webp" | "jpeg"; ext: string; contentType: string; seekSeconds: number }> = [
    { format: "webp", ext: "webp", contentType: "image/webp", seekSeconds: 1 },
    { format: "webp", ext: "webp", contentType: "image/webp", seekSeconds: 0 },
    { format: "jpeg", ext: "jpg", contentType: "image/jpeg", seekSeconds: 1 },
    { format: "jpeg", ext: "jpg", contentType: "image/jpeg", seekSeconds: 0 }
  ];

  for (const attempt of attempts) {
    const outputPath = path.join(workDir, `thumb-${attempt.format}-${attempt.seekSeconds}.${attempt.ext}`);
    try {
      await runFfmpeg(inputPath, outputPath, attempt.seekSeconds, attempt.format);
      return { outputPath, contentType: attempt.contentType, ext: attempt.ext, seekSeconds: attempt.seekSeconds };
    } catch (err) {
      console.warn(`[thumb-worker] ffmpeg failed (${attempt.format}, t=${attempt.seekSeconds}s):`, err);
    }
  }

  throw new Error("FFMPEG_ALL_ATTEMPTS_FAILED");
}

async function run(): Promise<void> {
  const config = getConfig();
  const db = createDb(config.databaseUrl);
  const s3 = createS3Clients(config);

  try {
    await migrate(db.pool);
  } catch (err) {
    console.error("[thumb-worker] migration failed", err);
    process.exitCode = 1;
    await db.close();
    return;
  }

  console.log("[thumb-worker] started");

  while (!shouldStop) {
    try {
      const didWork = await processOnce(db.pool, s3, config.s3BucketThumbnails);
      await sleep(didWork ? pollIntervalMs : idleSleepMs);
    } catch (err) {
      console.error("[thumb-worker] loop error:", err);
      await sleep(errorSleepMs);
    }
  }

  await db.close();
}

async function processOnce(
  pool: import("pg").Pool,
  s3: ReturnType<typeof createS3Clients>,
  thumbsBucket: string
): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<ThumbJob>(
      `
        SELECT v.id AS video_id,
               vf.bucket,
               vf.object_key
        FROM videos v
        JOIN video_files vf ON vf.video_id = v.id
        LEFT JOIN video_thumbnails vt ON vt.video_id = v.id
        WHERE v.deleted_at IS NULL
          AND v.status IN ('ready', 'published')
          AND vt.video_id IS NULL
        ORDER BY COALESCE(v.published_at, v.created_at) DESC, v.id DESC
        FOR UPDATE OF v SKIP LOCKED
        LIMIT 1
      `
    );

    const job = rows[0] ?? null;
    await client.query("COMMIT");

    if (!job) return false;

    const workDir = path.join(tmpdir(), `thumb-worker-${randomUUID()}`);
    await ensureDir(workDir);

    try {
      const inputPath = path.join(workDir, "input");
      const getRes = await s3.internal.send(new GetObjectCommand({ Bucket: job.bucket, Key: job.object_key }));
      await streamToFile(getRes.Body, inputPath);

      const generated = await generateThumbnail(inputPath, workDir);
      const label = generated.seekSeconds === 0 ? "t0s" : "t1s";
      const key = `generated/thumbs/${job.video_id}/${timestampKey()}-${label}-${THUMB_WIDTH}x${THUMB_HEIGHT}.${generated.ext}`;

      await s3.internal.send(
        new PutObjectCommand({
          Bucket: thumbsBucket,
          Key: key,
          Body: createReadStream(generated.outputPath),
          ContentType: generated.contentType
        })
      );

      await pool.query(
        `
          INSERT INTO video_thumbnails (video_id, bucket, object_key, content_type)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (video_id) DO UPDATE
          SET bucket = EXCLUDED.bucket,
              object_key = EXCLUDED.object_key,
              content_type = EXCLUDED.content_type,
              updated_at = now()
        `,
        [job.video_id, thumbsBucket, key, generated.contentType]
      );

      console.log(`[thumb-worker] generated thumbnail for ${job.video_id}`);
      return true;
    } catch (err) {
      console.error(`[thumb-worker] failed for ${job.video_id}:`, err);
      return false;
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback failures
    }
    throw err;
  } finally {
    client.release();
  }
}

await run();
