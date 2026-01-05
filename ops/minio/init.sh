#!/bin/sh
set -eu

require_env() {
  name="$1"
  eval "value=\${$name:-}"
  if [ -z "${value}" ]; then
    echo "❌ Missing required env var: ${name}" >&2
    exit 1
  fi
}

require_env MINIO_ROOT_USER
require_env MINIO_ROOT_PASSWORD
require_env MINIO_API_USER
require_env MINIO_API_PASSWORD
require_env MINIO_BUCKET_VIDEOS
require_env MINIO_BUCKET_THUMBS
require_env MINIO_BUCKET_AVATARS

SEED_DEMO="${SEED_DEMO:-true}"
if [ "${SEED_DEMO}" = "true" ]; then
  require_env SEED_DEMO_VIDEO_OBJECT_KEY
  require_env SEED_DEMO_THUMB_OBJECT_KEY
fi

alias_name="local"
endpoint="http://minio:9000"

echo "▶ Configuring mc alias..."
attempt=0
until mc alias set "${alias_name}" "${endpoint}" "${MINIO_ROOT_USER}" "${MINIO_ROOT_PASSWORD}" >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "${attempt}" -ge 30 ]; then
    echo "❌ Failed to configure mc alias after ${attempt} attempts (endpoint=${endpoint})" >&2
    exit 1
  fi
  sleep 1
done

echo "▶ Creating buckets (idempotent)..."
mc mb --ignore-existing "${alias_name}/${MINIO_BUCKET_VIDEOS}"
mc mb --ignore-existing "${alias_name}/${MINIO_BUCKET_THUMBS}"
mc mb --ignore-existing "${alias_name}/${MINIO_BUCKET_AVATARS}"

echo "▶ Ensuring API user exists..."
if mc admin user info "${alias_name}" "${MINIO_API_USER}" >/dev/null 2>&1; then
  mc admin user enable "${alias_name}" "${MINIO_API_USER}" >/dev/null 2>&1 || true
else
  mc admin user add "${alias_name}" "${MINIO_API_USER}" "${MINIO_API_PASSWORD}"
fi

echo "▶ Ensuring API policy exists + attached..."
policy_name="vedio-api"
if ! mc admin policy info "${alias_name}" "${policy_name}" >/dev/null 2>&1; then
  cat >/tmp/policy.json <<JSON
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:ListBucket", "s3:GetBucketLocation"],
      "Resource": [
        "arn:aws:s3:::${MINIO_BUCKET_VIDEOS}",
        "arn:aws:s3:::${MINIO_BUCKET_THUMBS}",
        "arn:aws:s3:::${MINIO_BUCKET_AVATARS}"
      ]
    },
    {
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:AbortMultipartUpload",
        "s3:ListMultipartUploadParts"
      ],
      "Resource": [
        "arn:aws:s3:::${MINIO_BUCKET_VIDEOS}/*",
        "arn:aws:s3:::${MINIO_BUCKET_THUMBS}/*",
        "arn:aws:s3:::${MINIO_BUCKET_AVATARS}/*"
      ]
    }
  ]
}
JSON
  mc admin policy create "${alias_name}" "${policy_name}" /tmp/policy.json
fi
mc admin policy attach "${alias_name}" "${policy_name}" --user "${MINIO_API_USER}"

echo "▶ CORS: configured on MinIO server via MINIO_API_CORS_ALLOW_ORIGIN (compose.yaml)"

if [ "${SEED_DEMO}" = "true" ]; then
  echo "▶ Seeding demo objects (idempotent)..."

  if [ -f /seed/demo.mp4 ]; then
    mc stat "${alias_name}/${MINIO_BUCKET_VIDEOS}/${SEED_DEMO_VIDEO_OBJECT_KEY}" >/dev/null 2>&1 || \
      mc cp --attr "Content-Type=video/mp4" /seed/demo.mp4 "${alias_name}/${MINIO_BUCKET_VIDEOS}/${SEED_DEMO_VIDEO_OBJECT_KEY}"
  else
    echo "⚠ /seed/demo.mp4 missing; skipping demo video object seed" >&2
  fi

  if [ -f /seed/demo.jpg ]; then
    mc stat "${alias_name}/${MINIO_BUCKET_THUMBS}/${SEED_DEMO_THUMB_OBJECT_KEY}" >/dev/null 2>&1 || \
      mc cp --attr "Content-Type=image/jpeg" /seed/demo.jpg "${alias_name}/${MINIO_BUCKET_THUMBS}/${SEED_DEMO_THUMB_OBJECT_KEY}"
  else
    echo "⚠ /seed/demo.jpg missing; skipping demo thumb object seed" >&2
  fi
else
  echo "▶ SEED_DEMO=${SEED_DEMO}; skipping demo object seed"
fi

echo "✅ MinIO bootstrap complete."
