"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef } from "react";

import VideoCover from "@/app/_components/VideoCover";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import {
  clearQueue,
  decodeQueueIds,
  encodeQueueIds,
  getQueueItems,
  moveQueueItem,
  removeFromQueue,
  replaceQueue,
  setQueueRepeatAll,
  type QueueItem,
  useQueue,
  useQueueRepeatAll,
} from "@/lib/queue";

const MAX_PLAY_ALL = 25;
const MAX_SHARE_ITEMS = 50;
const MAX_SHARE_URL_LENGTH = 1800;

type VideoResponse = {
  videoId: string;
  title: string;
  thumbnailUrl?: string | null;
};

function normalizeVideoResponse(data: unknown): VideoResponse | null {
  if (!data || typeof data !== "object") return null;
  const raw = data as Record<string, unknown>;
  const videoId = typeof raw.videoId === "string" ? raw.videoId : null;
  const title = typeof raw.title === "string" ? raw.title : null;
  if (!videoId || !title) return null;
  const thumbnailUrl = typeof raw.thumbnailUrl === "string" ? raw.thumbnailUrl : null;
  return { videoId, title, thumbnailUrl };
}

function patchQueueItem(videoId: string, patch: Partial<QueueItem>): void {
  const prev = getQueueItems();
  const next = prev.map((it) => (it.videoId === videoId ? { ...it, ...patch } : it));
  replaceQueue(next);
}

function clampIndex(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(Math.floor(value), Math.max(0, max)));
}

export default function QueueClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const queue = useQueue();
  const items = queue.items;
  const repeatAll = useQueueRepeatAll();

  const restoringRef = useRef<string | null>(null);

  useEffect(() => {
    const idsParam = searchParams.get("ids") ?? "";
    if (!idsParam) return;
    if (restoringRef.current === idsParam) return;
    restoringRef.current = idsParam;

    const ids = decodeQueueIds(idsParam);
    if (ids.length === 0) {
      toast({ variant: "error", title: "Invalid queue link." });
      return;
    }

    replaceQueue(ids.map((videoId) => ({ videoId })));
    toast({
      variant: "success",
      title: "Queue restored.",
      description: `${ids.length} item${ids.length === 1 ? "" : "s"} added.`,
    });
  }, [searchParams, toast]);

  const hydrateAttemptedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const missing = items
      .filter((it) => !hydrateAttemptedRef.current.has(it.videoId))
      .filter((it) => !it.title || !it.thumbnailUrl);

    if (missing.length === 0) return;

    const ac = new AbortController();

    (async () => {
      const toHydrate = missing.slice(0, MAX_PLAY_ALL);
      const workers = Array.from({ length: Math.min(3, toHydrate.length) }).map(async () => {
        while (toHydrate.length > 0) {
          const next = toHydrate.shift();
          if (!next) return;

          hydrateAttemptedRef.current.add(next.videoId);

          try {
            const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(next.videoId)}`), {
              signal: ac.signal,
              headers: { accept: "application/json" },
            });
            if (!res.ok) continue;
            const data = normalizeVideoResponse((await res.json()) as unknown);
            if (!data) continue;

            patchQueueItem(next.videoId, {
              title: data.title,
              thumbnailUrl: data.thumbnailUrl ?? null,
            });
          } catch (e) {
            if ((e as Error).name === "AbortError") return;
          }
        }
      });

      await Promise.all(workers);
    })();

    return () => ac.abort();
  }, [items]);

  const onClear = useCallback(() => {
    clearQueue();
    toast({ variant: "info", title: "Queue cleared." });
  }, [toast]);

  const onCopyLink = useCallback(async () => {
    if (items.length === 0) {
      toast({ variant: "error", title: "Queue is empty." });
      return;
    }

    const limited = items.slice(0, MAX_SHARE_ITEMS);
    const encodedIds = encodeQueueIds(limited);
    const url = `${window.location.origin}/queue?ids=${encodedIds}`;

    if (url.length > MAX_SHARE_URL_LENGTH) {
      toast({
        variant: "error",
        title: "Queue link too long.",
        description: `Try fewer items (max ${MAX_SHARE_ITEMS}).`,
      });
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
      toast({ variant: "success", title: "Queue link copied." });
    } catch {
      toast({ variant: "error", title: "Clipboard blocked.", description: url });
    }
  }, [items, toast]);

  const onShuffle = useCallback(() => {
    if (items.length < 2) {
      toast({ variant: "error", title: "Add more items to shuffle." });
      return;
    }

    const next = items.slice();
    for (let i = next.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }

    const sameOrder = next.every((it, idx) => it.videoId === items[idx]?.videoId);
    if (sameOrder) next.reverse();

    replaceQueue(next);
    toast({ variant: "success", title: "Queue shuffled." });
  }, [items, toast]);

  const onPlayFromStart = useCallback(() => {
    const first = items[0];
    if (!first) return;
    router.push(`/watch/${encodeURIComponent(first.videoId)}`);
  }, [items, router]);

  const dragIdRef = useRef<string | null>(null);

  const onDropAt = useCallback((targetVideoId: string, targetIndex: number) => {
    const dragged = dragIdRef.current;
    dragIdRef.current = null;
    if (!dragged) return;
    if (dragged === targetVideoId) return;
    moveQueueItem(dragged, targetIndex);
  }, []);

  const content = useMemo(() => {
    if (items.length === 0) {
      return (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Your queue is empty</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Add videos from Browse/Search using the <span className="text-foreground">⋯</span>{" "}
            menu.
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
              Browse videos
            </Link>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-muted-foreground">
            {items.length} item{items.length === 1 ? "" : "s"} in this browser.
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onPlayFromStart}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Play from start
            </button>
            <button
              type="button"
              onClick={onShuffle}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Shuffle
            </button>
            <button
              type="button"
              aria-pressed={repeatAll}
              onClick={() => setQueueRepeatAll(!repeatAll)}
              className={cx(
                ui.button.base,
                ui.button.secondary,
                ui.button.sm,
                repeatAll ? "border-accent/40 bg-accent/10" : "",
              )}
            >
              Repeat all: {repeatAll ? "On" : "Off"}
            </button>
            <button
              type="button"
              onClick={() => void onCopyLink()}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Copy queue link
            </button>
            <button
              type="button"
              onClick={onClear}
              className={cx(ui.button.base, ui.button.destructive, ui.button.sm)}
            >
              Clear
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {items.map((it, index) => {
            const title = it.title && it.title.trim() ? it.title : it.videoId;
            const thumb = it.thumbnailUrl ?? null;

            return (
              <div
                key={it.videoId}
                className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-2"
                draggable
                onDragStart={(e) => {
                  dragIdRef.current = it.videoId;
                  try {
                    e.dataTransfer.setData("text/plain", it.videoId);
                    e.dataTransfer.effectAllowed = "move";
                  } catch {
                    // ignore
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  try {
                    e.dataTransfer.dropEffect = "move";
                  } catch {
                    // ignore
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  onDropAt(it.videoId, index);
                }}
                onDragEnd={() => {
                  dragIdRef.current = null;
                }}
              >
                <Link
                  href={`/watch/${encodeURIComponent(it.videoId)}`}
                  className="flex min-w-0 flex-1 items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="w-28 shrink-0 overflow-hidden rounded-xl border border-border bg-surface-2 sm:w-32">
                    <VideoCover thumbnailUrl={thumb} />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{title}</div>
                    <div className="mt-1 truncate text-xs text-muted-foreground">
                      {it.videoId}
                    </div>
                  </div>
                </Link>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                    onClick={() => moveQueueItem(it.videoId, clampIndex(index - 1, items.length - 1))}
                    aria-label="Move up"
                    title="Move up"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                    onClick={() => moveQueueItem(it.videoId, clampIndex(index + 1, items.length - 1))}
                    aria-label="Move down"
                    title="Move down"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                    onClick={() => {
                      removeFromQueue(it.videoId);
                      toast({ variant: "info", title: "Removed from queue." });
                    }}
                    aria-label="Remove"
                    title="Remove"
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }, [items, onClear, onCopyLink, onDropAt, onPlayFromStart, onShuffle, repeatAll, toast]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Queue</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Local playback queue stored in your browser.
        </p>
      </div>

      {content}
    </div>
  );
}
