import {
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Config } from "./config.js";

export type S3Clients = {
  internal: S3Client;
  public: S3Client;
};

export function createS3Clients(config: Config): S3Clients {
  const base = {
    region: config.s3Region,
    credentials: {
      accessKeyId: config.s3AccessKey,
      secretAccessKey: config.s3SecretKey
    },
    forcePathStyle: config.s3ForcePathStyle
  };

  return {
    internal: new S3Client({ ...base, endpoint: config.s3InternalEndpoint }),
    public: new S3Client({ ...base, endpoint: config.s3PublicEndpoint })
  };
}

export async function minioOk(client: S3Client, bucket: string): Promise<boolean> {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return true;
  } catch {
    return false;
  }
}

export async function objectExists(client: S3Client, bucket: string, key: string): Promise<boolean> {
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

export async function presignPut(
  client: S3Client,
  args: { bucket: string; key: string; contentType: string; expiresInSeconds: number }
): Promise<{ url: string; expiresAt: string }> {
  const url = await getSignedUrl(
    client,
    new PutObjectCommand({ Bucket: args.bucket, Key: args.key, ContentType: args.contentType }),
    { expiresIn: args.expiresInSeconds }
  );
  return { url, expiresAt: new Date(Date.now() + args.expiresInSeconds * 1000).toISOString() };
}

export async function presignGet(
  client: S3Client,
  args: {
    bucket: string;
    key: string;
    responseContentType: string;
    responseContentDisposition?: string;
    expiresInSeconds: number;
  }
): Promise<{ url: string; expiresAt: string }> {
  const url = await getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: args.bucket,
      Key: args.key,
      ResponseContentType: args.responseContentType,
      ResponseContentDisposition: args.responseContentDisposition
    }),
    { expiresIn: args.expiresInSeconds }
  );
  return { url, expiresAt: new Date(Date.now() + args.expiresInSeconds * 1000).toISOString() };
}
