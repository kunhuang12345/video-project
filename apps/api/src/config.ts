import { z } from "zod";

const envSchema = z.object({
  PORT: z.string().optional(),
  DATABASE_URL: z.string().min(1),
  // Accept both our earlier naming and Ops compose naming.
  S3_ACCESS_KEY: z.string().min(1).optional(),
  S3_SECRET_KEY: z.string().min(1).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  // Helpful when running `apps/api` outside compose using the repo-root `.env`.
  MINIO_API_USER: z.string().min(1).optional(),
  MINIO_API_PASSWORD: z.string().min(1).optional(),
  MINIO_APP_USER: z.string().min(1).optional(),
  MINIO_APP_PASSWORD: z.string().min(1).optional(),
  S3_REGION: z.string().min(1).default("us-east-1"),
  S3_FORCE_PATH_STYLE: z.string().optional(),
  S3_USE_SSL: z.string().optional(),
  S3_INTERNAL_ENDPOINT: z.string().min(1),
  S3_PUBLIC_ENDPOINT: z.string().min(1),
  MINIO_BUCKET_VIDEOS: z.string().min(1).optional(),
  MINIO_BUCKET_THUMBNAILS: z.string().min(1).optional(),
  MINIO_BUCKET_THUMBS: z.string().min(1).optional(),
  MINIO_BUCKET_AVATARS: z.string().min(1).optional(),
  S3_BUCKET_VIDEOS: z.string().min(1).optional(),
  S3_BUCKET_THUMBNAILS: z.string().min(1).optional(),
  S3_BUCKET_THUMBS: z.string().min(1).optional(),
  S3_BUCKET_AVATARS: z.string().min(1).optional(),
  SEED_DEMO: z.string().optional(),
  SEED_DEMO_VIDEO_ID: z.string().optional(),
  SEED_DEMO_TITLE: z.string().optional(),
  SEED_DEMO_VIDEO_OBJECT_KEY: z.string().optional(),
  SEED_DEMO_THUMB_OBJECT_KEY: z.string().optional(),
  ADMIN_KEY: z.string().optional(),
  ALLOW_ADMIN_KEY: z.string().optional(),
  AUTH_SESSION_TTL_SECONDS: z.string().optional(),
  AUTH_BOOTSTRAP: z.string().optional(),
  AUTH_BOOTSTRAP_EMAIL: z.string().optional(),
  AUTH_BOOTSTRAP_PASSWORD: z.string().optional(),
  AUTH_BOOTSTRAP_IS_ADMIN: z.string().optional(),

  // Iter-10 (F147): Web Push (VAPID) config (safe-by-default; endpoints return 404 when unset).
  PUSH_VAPID_PUBLIC_KEY: z.string().min(1).optional(),
  PUSH_VAPID_PRIVATE_KEY: z.string().min(1).optional(),
  PUSH_SUBJECT: z.string().min(1).optional()
});

export type Config = {
  port: number;
  databaseUrl: string;
  s3AccessKey: string;
  s3SecretKey: string;
  s3Region: string;
  s3ForcePathStyle: boolean;
  s3UseSsl: boolean;
  s3InternalEndpoint: string;
  s3PublicEndpoint: string;
  s3BucketVideos: string;
  s3BucketThumbnails: string;
  s3BucketAvatars: string;
  seedDemo: boolean;
  seedDemoVideoId: string;
  seedDemoTitle: string;
  seedDemoVideoObjectKey: string;
  seedDemoThumbObjectKey: string | null;
  adminKey: string | null;
  allowAdminKey: boolean;
  authSessionTtlSeconds: number;
  authBootstrap: boolean;
  authBootstrapEmail: string | null;
  authBootstrapPassword: string | null;
  authBootstrapIsAdmin: boolean;

  pushVapidPublicKey: string | null;
  pushVapidPrivateKey: string | null;
  pushSubject: string | null;
};

function parsePort(raw: string | undefined, fallback: number): number {
  if (!raw || !raw.trim()) return fallback;
  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid PORT: ${raw}`);
  }
  return port;
}

function parseBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  const v = raw.trim().toLowerCase();
  if (v === "true" || v === "1" || v === "yes") return true;
  if (v === "false" || v === "0" || v === "no") return false;
  return fallback;
}

function parseIntStrict(label: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid ${label}: ${raw}`);
  }
  return value;
}

function requireUrl(label: string, raw: string): string {
  try {
    new URL(raw);
    return raw;
  } catch {
    throw new Error(`Invalid ${label}: ${raw}`);
  }
}

const uuidLikeSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

function firstNonEmpty(...values: Array<string | undefined | null>): string | null {
  for (const v of values) {
    if (!v) continue;
    const trimmed = v.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

export function getConfig(): Config {
  const env = envSchema.parse({
    PORT: process.env.PORT,
    DATABASE_URL: process.env.DATABASE_URL,
    S3_ACCESS_KEY: process.env.S3_ACCESS_KEY,
    S3_SECRET_KEY: process.env.S3_SECRET_KEY,
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
    MINIO_API_USER: process.env.MINIO_API_USER,
    MINIO_API_PASSWORD: process.env.MINIO_API_PASSWORD,
    MINIO_APP_USER: process.env.MINIO_APP_USER,
    MINIO_APP_PASSWORD: process.env.MINIO_APP_PASSWORD,
    S3_REGION: process.env.S3_REGION,
    S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE,
    S3_USE_SSL: process.env.S3_USE_SSL,
    S3_INTERNAL_ENDPOINT: process.env.S3_INTERNAL_ENDPOINT,
    S3_PUBLIC_ENDPOINT: process.env.S3_PUBLIC_ENDPOINT,
    MINIO_BUCKET_VIDEOS: process.env.MINIO_BUCKET_VIDEOS,
    MINIO_BUCKET_THUMBNAILS: process.env.MINIO_BUCKET_THUMBNAILS,
    MINIO_BUCKET_THUMBS: process.env.MINIO_BUCKET_THUMBS,
    MINIO_BUCKET_AVATARS: process.env.MINIO_BUCKET_AVATARS,
    S3_BUCKET_VIDEOS: process.env.S3_BUCKET_VIDEOS,
    S3_BUCKET_THUMBNAILS: process.env.S3_BUCKET_THUMBNAILS,
    S3_BUCKET_THUMBS: process.env.S3_BUCKET_THUMBS,
    S3_BUCKET_AVATARS: process.env.S3_BUCKET_AVATARS,
    SEED_DEMO: process.env.SEED_DEMO,
    SEED_DEMO_VIDEO_ID: process.env.SEED_DEMO_VIDEO_ID,
    SEED_DEMO_TITLE: process.env.SEED_DEMO_TITLE,
    SEED_DEMO_VIDEO_OBJECT_KEY: process.env.SEED_DEMO_VIDEO_OBJECT_KEY,
    SEED_DEMO_THUMB_OBJECT_KEY: process.env.SEED_DEMO_THUMB_OBJECT_KEY,
    ADMIN_KEY: process.env.ADMIN_KEY,
    ALLOW_ADMIN_KEY: process.env.ALLOW_ADMIN_KEY,
    AUTH_SESSION_TTL_SECONDS: process.env.AUTH_SESSION_TTL_SECONDS,
    AUTH_BOOTSTRAP: process.env.AUTH_BOOTSTRAP,
    AUTH_BOOTSTRAP_EMAIL: process.env.AUTH_BOOTSTRAP_EMAIL,
    AUTH_BOOTSTRAP_PASSWORD: process.env.AUTH_BOOTSTRAP_PASSWORD,
    AUTH_BOOTSTRAP_IS_ADMIN: process.env.AUTH_BOOTSTRAP_IS_ADMIN,
    PUSH_VAPID_PUBLIC_KEY: process.env.PUSH_VAPID_PUBLIC_KEY?.trim() || undefined,
    PUSH_VAPID_PRIVATE_KEY: process.env.PUSH_VAPID_PRIVATE_KEY?.trim() || undefined,
    PUSH_SUBJECT: process.env.PUSH_SUBJECT?.trim() || undefined
  });

  const s3AccessKey = firstNonEmpty(env.S3_ACCESS_KEY_ID, env.S3_ACCESS_KEY, env.MINIO_API_USER, env.MINIO_APP_USER);
  const s3SecretKey = firstNonEmpty(
    env.S3_SECRET_ACCESS_KEY,
    env.S3_SECRET_KEY,
    env.MINIO_API_PASSWORD,
    env.MINIO_APP_PASSWORD
  );
  if (!s3AccessKey) throw new Error("Missing S3 access key (set S3_ACCESS_KEY_ID or S3_ACCESS_KEY)");
  if (!s3SecretKey) throw new Error("Missing S3 secret key (set S3_SECRET_ACCESS_KEY or S3_SECRET_KEY)");

  const seedDemoVideoIdRaw = firstNonEmpty(env.SEED_DEMO_VIDEO_ID) ?? "00000000-0000-4000-8000-000000000001";
  const seedDemoTitle = firstNonEmpty(env.SEED_DEMO_TITLE) ?? "Demo Video";
  const seedDemoVideoObjectKey = firstNonEmpty(env.SEED_DEMO_VIDEO_OBJECT_KEY) ?? "seed/demo.mp4";
  const seedDemoThumbObjectKey = firstNonEmpty(env.SEED_DEMO_THUMB_OBJECT_KEY);

  const parsedSeedDemoVideoId = uuidLikeSchema.parse(seedDemoVideoIdRaw);
  if (!seedDemoTitle) throw new Error("SEED_DEMO_TITLE must not be empty");
  if (!seedDemoVideoObjectKey) throw new Error("SEED_DEMO_VIDEO_OBJECT_KEY must not be empty");

  const s3BucketVideos = firstNonEmpty(env.MINIO_BUCKET_VIDEOS, env.S3_BUCKET_VIDEOS) ?? "videos";
  const s3BucketThumbnails =
    firstNonEmpty(env.MINIO_BUCKET_THUMBNAILS, env.MINIO_BUCKET_THUMBS, env.S3_BUCKET_THUMBNAILS, env.S3_BUCKET_THUMBS) ??
    "thumbnails";
  const s3BucketAvatars = firstNonEmpty(env.MINIO_BUCKET_AVATARS, env.S3_BUCKET_AVATARS) ?? "avatars";

  const authBootstrapEmail = firstNonEmpty(env.AUTH_BOOTSTRAP_EMAIL);
  const authBootstrapPassword = firstNonEmpty(env.AUTH_BOOTSTRAP_PASSWORD);
  const authBootstrap = parseBool(env.AUTH_BOOTSTRAP, Boolean(authBootstrapEmail && authBootstrapPassword));
  const authBootstrapIsAdmin = parseBool(env.AUTH_BOOTSTRAP_IS_ADMIN, true);
  const authSessionTtlSeconds = parseIntStrict("AUTH_SESSION_TTL_SECONDS", env.AUTH_SESSION_TTL_SECONDS, 60 * 60 * 24 * 7);
  const allowAdminKey = parseBool(env.ALLOW_ADMIN_KEY, true);

  const pushVapidPublicKey = firstNonEmpty(env.PUSH_VAPID_PUBLIC_KEY);
  const pushVapidPrivateKey = firstNonEmpty(env.PUSH_VAPID_PRIVATE_KEY);
  const pushSubject = firstNonEmpty(env.PUSH_SUBJECT);
  if ((pushVapidPublicKey && !pushVapidPrivateKey) || (!pushVapidPublicKey && pushVapidPrivateKey)) {
    throw new Error("PUSH_VAPID_PUBLIC_KEY and PUSH_VAPID_PRIVATE_KEY must be set together");
  }

  return {
    port: parsePort(env.PORT, 8080),
    databaseUrl: env.DATABASE_URL,
    s3AccessKey,
    s3SecretKey,
    s3Region: env.S3_REGION,
    s3ForcePathStyle: parseBool(env.S3_FORCE_PATH_STYLE, true),
    s3UseSsl: parseBool(env.S3_USE_SSL, false),
    s3InternalEndpoint: requireUrl("S3_INTERNAL_ENDPOINT", env.S3_INTERNAL_ENDPOINT),
    s3PublicEndpoint: requireUrl("S3_PUBLIC_ENDPOINT", env.S3_PUBLIC_ENDPOINT),
    s3BucketVideos,
    s3BucketThumbnails,
    s3BucketAvatars,
    seedDemo: parseBool(env.SEED_DEMO, false),
    seedDemoVideoId: parsedSeedDemoVideoId,
    seedDemoTitle,
    seedDemoVideoObjectKey,
    seedDemoThumbObjectKey,
    adminKey: env.ADMIN_KEY?.trim() ? env.ADMIN_KEY.trim() : null,
    allowAdminKey,
    authSessionTtlSeconds,
    authBootstrap,
    authBootstrapEmail,
    authBootstrapPassword,
    authBootstrapIsAdmin,

    pushVapidPublicKey,
    pushVapidPrivateKey,
    pushSubject
  };
}
