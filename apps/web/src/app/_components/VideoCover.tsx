/* eslint-disable @next/next/no-img-element */

"use client";

import { useState } from "react";

export default function VideoCover({
  thumbnailUrl,
  status,
  showStatus = false,
  progressPercent,
  watched,
}: {
  thumbnailUrl?: string | null;
  status?: string | null;
  showStatus?: boolean;
  progressPercent?: number | null;
  watched?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(thumbnailUrl) && failedUrl !== thumbnailUrl;
  const progress = (() => {
    const n = typeof progressPercent === "number" ? progressPercent : Number(progressPercent);
    if (!Number.isFinite(n)) return null;
    const clamped = Math.max(0, Math.min(1, n));
    if (clamped <= 0.001) return null;
    if (clamped >= 0.999) return null;
    return clamped;
  })();

  return (
    <div className="relative aspect-video w-full overflow-hidden bg-gradient-to-br from-surface-2 via-surface to-transparent">
      {showImage ? (
        <img
          src={thumbnailUrl ?? undefined}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setFailedUrl(thumbnailUrl ?? null)}
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center">
          <div className="rounded-full border border-border bg-surface/80 px-3 py-1 text-xs text-muted-foreground backdrop-blur">
            No cover
          </div>
        </div>
      )}

      {showStatus && status ? (
        <div className="absolute right-3 top-3 rounded-full border border-border bg-background/70 px-2 py-1 text-[10px] text-foreground backdrop-blur">
          {status}
        </div>
      ) : null}

      {watched ? (
        <div className="absolute left-3 top-3 rounded-full border border-border bg-background/70 px-2 py-1 text-[10px] text-foreground backdrop-blur">
          Watched
        </div>
      ) : null}

      {progress !== null ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0">
          <div className="h-1 bg-background/40">
            <div className="h-full bg-accent" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
