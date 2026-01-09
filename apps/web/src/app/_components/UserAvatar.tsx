/* eslint-disable @next/next/no-img-element */

"use client";

import { useMemo, useState } from "react";

import { cx } from "./ui/uiClasses";

export default function UserAvatar({
  src,
  name,
  alt,
  size = 32,
  className,
}: {
  src?: string | null;
  name?: string | null;
  alt?: string;
  size?: number;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(src) && failedUrl !== src;

  const initial = useMemo(() => {
    const raw = (name ?? "").trim();
    if (raw) return raw.slice(0, 1).toUpperCase();
    return "?";
  }, [name]);

  return (
    <div
      className={cx(
        "relative shrink-0 overflow-hidden rounded-full border border-border bg-surface-2",
        className,
      )}
      style={{ width: size, height: size }}
      aria-hidden={alt ? undefined : "true"}
    >
      {showImage ? (
        <img
          src={src ?? undefined}
          alt={alt ?? ""}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setFailedUrl(src ?? null)}
        />
      ) : (
        <div className="grid h-full w-full place-items-center text-xs font-semibold text-muted-foreground">
          {initial}
        </div>
      )}
    </div>
  );
}

