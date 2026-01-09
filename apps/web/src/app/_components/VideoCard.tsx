"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatWhen } from "@/lib/formatWhen";
import { formatViewCount, shortId } from "@/lib/p5Discoverability";
import { addToQueue, getQueueItems, playNext } from "@/lib/queue";
import type { VideoListItem } from "@/lib/videoModels";
import UserAvatar from "./UserAvatar";
import VideoCover from "./VideoCover";
import { highlightText } from "./ui/highlight";
import { cx, ui } from "./ui/uiClasses";
import { useToast } from "./ui/toast";

function MoreIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M6 12h.01M12 12h.01M18 12h.01"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function VideoCard({
  video,
  href,
  showStatus = false,
  highlightQuery,
  currentVideoId,
  progress,
}: {
  video: VideoListItem;
  href: string;
  showStatus?: boolean;
  highlightQuery?: string;
  currentVideoId?: string | null;
  progress?: { positionSeconds: number; durationSeconds: number } | null;
}) {
  const { toast } = useToast();

  const when = formatWhen(video.publishedAt) ?? formatWhen(video.createdAt) ?? "—";
  const viewCountLabel = useMemo(() => {
    const formatted = formatViewCount(video.viewCount);
    return `${formatted ?? "—"} views`;
  }, [video.viewCount]);

  const title = highlightQuery ? highlightText(video.title, highlightQuery) : video.title;
  const description = video.description
    ? highlightQuery
      ? highlightText(video.description, highlightQuery)
      : video.description
    : "—";

  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  const [open, setOpen] = useState(false);

  const closeMenu = useCallback(() => {
    const el = detailsRef.current;
    if (el) el.open = false;
  }, []);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const root = detailsRef.current;
      if (!root) return;
      if (root.contains(e.target as Node)) return;
      closeMenu();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closeMenu, open]);

  const menuItemClass = useMemo(
    () =>
      cx(
        "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "text-foreground hover:bg-surface-2 active:bg-surface-2/80",
      ),
    [],
  );

  const onAdd = useCallback(() => {
    closeMenu();
    const existed = getQueueItems().some((it) => it.videoId === video.videoId);
    addToQueue({
      videoId: video.videoId,
      title: video.title,
      thumbnailUrl: video.thumbnailUrl ?? null,
    });
    toast({
      variant: existed ? "info" : "success",
      title: existed ? "Already in queue." : "Added to queue.",
    });
  }, [closeMenu, toast, video.thumbnailUrl, video.title, video.videoId]);

  const onPlayNext = useCallback(() => {
    closeMenu();
    playNext(
      {
        videoId: video.videoId,
        title: video.title,
        thumbnailUrl: video.thumbnailUrl ?? null,
      },
      currentVideoId ?? null,
    );
    toast({ variant: "success", title: "Queued as next." });
  }, [closeMenu, currentVideoId, toast, video.thumbnailUrl, video.title, video.videoId]);

  const creatorUserId = (video.creatorUserId ?? "").trim() || null;
  const creatorName = useMemo(() => {
    const raw = (video.creatorDisplayName ?? "").trim();
    if (raw) return raw;
    if (!creatorUserId) return null;
    return shortId(creatorUserId);
  }, [creatorUserId, video.creatorDisplayName]);

  const progressPercent = useMemo(() => {
    if (!progress) return null;
    const pos = Number(progress.positionSeconds);
    const dur = Number(progress.durationSeconds);
    if (!Number.isFinite(pos) || !Number.isFinite(dur)) return null;
    if (pos <= 0 || dur <= 0) return null;
    return Math.max(0, Math.min(1, pos / dur));
  }, [progress]);

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border bg-surface transition hover:border-muted-foreground/40 hover:bg-surface-2">
      <Link
        href={href}
        className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <VideoCover
          thumbnailUrl={video.thumbnailUrl}
          status={video.status}
          showStatus={showStatus}
          progressPercent={progressPercent}
        />
      </Link>

      <div className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <Link
            href={href}
            className="min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="truncate text-sm font-semibold">{title}</div>
          </Link>
        </div>

        {creatorUserId && creatorName ? (
          <Link
            href={`/channel/${encodeURIComponent(creatorUserId)}`}
            className="inline-flex min-w-0 max-w-full items-center gap-2 text-xs text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <UserAvatar
              src={video.creatorAvatarUrl ?? null}
              name={creatorName}
              alt={creatorName}
              size={18}
              className="border-border"
            />
            <span className="min-w-0 truncate">{creatorName}</span>
          </Link>
        ) : null}

        <div className="line-clamp-2 text-xs text-muted-foreground">{description}</div>

        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="shrink-0">{when}</span>
          <span className="min-w-0 truncate">{viewCountLabel}</span>
          <span className="shrink-0 text-muted-foreground group-hover:text-foreground">
            Watch →
          </span>
        </div>
      </div>

      <details
        ref={detailsRef}
        className="absolute right-3 top-3 z-20 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100"
        onToggle={() => setOpen(Boolean(detailsRef.current?.open))}
      >
        <summary
          className={cx(
            "list-none [&::-webkit-details-marker]:hidden",
            ui.button.base,
            ui.button.secondary,
            ui.button.icon,
            "size-9",
          )}
          aria-label="Queue actions"
        >
          <MoreIcon className="size-5 text-muted-foreground" />
        </summary>

        <div
          className={[
            "absolute right-0 top-[calc(100%+0.5rem)] z-30 w-56 overflow-hidden rounded-2xl border border-border bg-surface shadow-lg",
            "p-2",
          ].join(" ")}
          role="menu"
        >
          <button type="button" className={menuItemClass} onClick={onAdd} role="menuitem">
            Add to queue
          </button>
          <button
            type="button"
            className={menuItemClass}
            onClick={onPlayNext}
            role="menuitem"
          >
            Play next
          </button>
          <div className="my-2 h-px bg-border" />
          <Link href="/queue" className={menuItemClass} onClick={closeMenu} role="menuitem">
            Open queue
          </Link>
        </div>
      </details>
    </div>
  );
}
