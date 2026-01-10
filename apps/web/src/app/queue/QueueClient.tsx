"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import VideoCover from "@/app/_components/VideoCover";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { type GroupVisibility } from "@/lib/groupModels";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";
import {
  clearQueue,
  decodeQueueIds,
  encodeQueueIds,
  getQueueItems,
  moveQueueItem,
  removeFromQueue,
  replaceQueue,
  setQueueAutoAddWatched,
  setQueueRepeatAll,
  type QueueItem,
  useQueue,
  useQueueAutoAddWatched,
  useQueueRepeatAll,
} from "@/lib/queue";
import {
  clearQueueWatchHistory,
  removeQueueWatchHistory,
  useQueueWatchHistory,
} from "@/lib/queueHistory";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";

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

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function parseGroupId(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split("/").filter(Boolean);
    if ((parts[0] === "groups" || parts[0] === "playlists") && parts[1]) {
      return decodeURIComponent(parts[1]);
    }
  } catch {
    // ignore
  }

  return trimmed;
}

function safeQueueItemsFromVideos(items: VideoListItem[]): QueueItem[] {
  return items.flatMap((v) => {
    if (!v || typeof v.videoId !== "string") return [];
    return [
      {
        videoId: v.videoId,
        title: typeof v.title === "string" && v.title.trim() ? v.title : v.videoId,
        thumbnailUrl: typeof v.thumbnailUrl === "string" ? v.thumbnailUrl : null,
      },
    ];
  });
}

export default function QueueClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const queue = useQueue();
  const items = queue.items;
  const repeatAll = useQueueRepeatAll();
  const autoAddWatched = useQueueAutoAddWatched();
  const queueHistory = useQueueWatchHistory();

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    queueMicrotask(() => {
      setToken(getStoredAuthToken());
    });
  }, []);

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

  const onClearHistory = useCallback(() => {
    clearQueueWatchHistory();
    toast({ variant: "info", title: "History cleared." });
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

  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveVisibility, setSaveVisibility] = useState<GroupVisibility>("private");
  const [saveBusy, setSaveBusy] = useState(false);

  const onOpenSave = useCallback(() => {
    if (!authHeader) {
      router.push(loginHref("/queue"));
      return;
    }
    setSaveName("");
    setSaveVisibility("private");
    setSaveOpen(true);
  }, [authHeader, router]);

  const onCloseSave = useCallback(() => {
    if (saveBusy) return;
    setSaveOpen(false);
  }, [saveBusy]);

  const onSaveAsGroup = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref("/queue"));
      return;
    }
    const name = saveName.trim();
    if (!name) {
      toast({ variant: "error", title: "Group name is required." });
      return;
    }
    if (items.length === 0) {
      toast({ variant: "error", title: "Queue is empty." });
      return;
    }

    setSaveBusy(true);
    try {
      const createRes = await fetch(apiPath("/v1/me/groups"), {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ name, visibility: saveVisibility }),
      });

      if (createRes.status === 401 || createRes.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref("/queue"));
        return;
      }

      if (!createRes.ok) throw new Error(`Create group failed: ${createRes.status}`);

      const created = (await createRes.json().catch(() => null)) as
        | { groupId?: unknown; name?: unknown }
        | null;
      const groupId =
        created && typeof created.groupId === "string" ? created.groupId : null;
      if (!groupId) throw new Error("Create group failed: missing groupId");

      let added = 0;
      let failed = 0;
      const queueIds = items.map((it) => it.videoId);
      const pending = [...queueIds];
      const workers = Array.from({ length: Math.min(3, pending.length) }).map(async () => {
        while (pending.length > 0) {
          const videoId = pending.shift();
          if (!videoId) return;
          try {
            const res = await fetch(
              apiPath(
                `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(videoId)}`,
              ),
              {
                method: "PUT",
                headers: { accept: "application/json", Authorization: authHeader },
              },
            );
            if (res.status === 401 || res.status === 403) {
              failed += 1;
              continue;
            }
            if (!res.ok) {
              failed += 1;
              continue;
            }
            added += 1;
          } catch {
            failed += 1;
          }
        }
      });
      await Promise.all(workers);

      toast({
        variant: failed ? "error" : "success",
        title: "Saved queue as group.",
        description: `Group: ${name} · Added ${added}/${queueIds.length}${failed ? ` · ${failed} failed` : ""} · /groups/${groupId}`,
        durationMs: failed ? 8_000 : 5_000,
      });

      setSaveOpen(false);
    } catch (e) {
      toast({
        variant: "error",
        title: "Save as group failed.",
        description: (e as Error).message || "Request failed",
        durationMs: 8_000,
      });
    } finally {
      setSaveBusy(false);
    }
  }, [authHeader, items, router, saveName, saveVisibility, toast]);

  const [loadOpen, setLoadOpen] = useState(false);
  const [loadValue, setLoadValue] = useState("");
  const [loadBusy, setLoadBusy] = useState(false);

  const onOpenLoad = useCallback(() => {
    setLoadValue("");
    setLoadOpen(true);
  }, []);

  const onCloseLoad = useCallback(() => {
    if (loadBusy) return;
    setLoadOpen(false);
  }, [loadBusy]);

  const onLoadFromGroup = useCallback(async () => {
    const groupId = parseGroupId(loadValue);
    if (!groupId) {
      toast({ variant: "error", title: "Paste a group link or groupId." });
      return;
    }

    setLoadBusy(true);
    try {
      const existing = getQueueItems();
      const existingIds = new Set(existing.map((it) => it.videoId));

      let cursor: string | null = null;
      let loadedVideos: VideoListItem[] = [];
      let groupName: string | null = null;

      for (let page = 0; page < 5; page += 1) {
        const params = new URLSearchParams();
        params.set("limit", "50");
        if (cursor) params.set("cursor", cursor);

        const res = await fetch(apiPath(`/v1/groups/${encodeURIComponent(groupId)}?${params.toString()}`), {
          headers: { accept: "application/json" },
        });
        if (res.status === 404) throw new Error("Group not found (or has no published videos).");
        if (!res.ok) throw new Error(`Load failed: ${res.status}`);

        const data = (await res.json()) as unknown;
        if (!groupName && data && typeof data === "object") {
          const raw = data as Record<string, unknown>;
          if (typeof raw.name === "string" && raw.name.trim()) groupName = raw.name.trim();
        }

        const pageItems = extractVideoItems(data);
        loadedVideos = [...loadedVideos, ...pageItems];

        const next =
          data && typeof data === "object" && "nextCursor" in (data as Record<string, unknown>)
            ? (data as Record<string, unknown>).nextCursor
            : null;
        cursor = typeof next === "string" ? next : null;
        if (!cursor) break;
      }

      const incoming = safeQueueItemsFromVideos(loadedVideos);
      const toAppend: QueueItem[] = [];
      let skipped = 0;
      for (const it of incoming) {
        if (existingIds.has(it.videoId)) {
          skipped += 1;
          continue;
        }
        existingIds.add(it.videoId);
        toAppend.push(it);
      }

      replaceQueue([...existing, ...toAppend]);

      toast({
        variant: "success",
        title: "Loaded from group.",
        description: `${toAppend.length} added${skipped ? ` · ${skipped} skipped` : ""}${
          groupName ? ` · ${groupName}` : ""
        }`,
      });

      setLoadOpen(false);
    } catch (e) {
      toast({
        variant: "error",
        title: "Load from group failed.",
        description: (e as Error).message || "Request failed",
        durationMs: 8_000,
      });
    } finally {
      setLoadBusy(false);
    }
  }, [loadValue, toast]);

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
              onClick={onOpenSave}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Save as group
            </button>
            <button
              type="button"
              onClick={onOpenLoad}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Load from group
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
  }, [
    items,
    onClear,
    onCopyLink,
    onDropAt,
    onOpenLoad,
    onOpenSave,
    onPlayFromStart,
    onShuffle,
    repeatAll,
    toast,
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Queue</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Local playback queue stored in your browser.
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="text-sm font-medium">Recently watched</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Tracks completed queue items on this device.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className={ui.control.checkbox}
                checked={autoAddWatched}
                onChange={(e) => setQueueAutoAddWatched(e.target.checked)}
              />
              Auto-add watched
            </label>
            <button
              type="button"
              onClick={onClearHistory}
              disabled={queueHistory.length === 0}
              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
            >
              Clear history
            </button>
          </div>
        </div>

        {queueHistory.length === 0 ? (
          <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
            No recently watched items yet.
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {queueHistory.map((it) => (
              <div
                key={it.videoId}
                className="flex flex-col gap-2 rounded-xl border border-border bg-surface-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <Link
                  href={`/watch/${encodeURIComponent(it.videoId)}`}
                  className="flex min-w-0 items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="w-28 shrink-0 overflow-hidden rounded-xl border border-border bg-surface sm:w-32">
                    <VideoCover thumbnailUrl={it.thumbnailUrl ?? null} />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{it.title || it.videoId}</div>
                    <div className="mt-1 truncate text-xs text-muted-foreground">{it.videoId}</div>
                  </div>
                </Link>

                <div className="flex shrink-0 flex-wrap gap-2">
                  <Link
                    href={`/watch/${encodeURIComponent(it.videoId)}`}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Replay
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      removeQueueWatchHistory(it.videoId);
                      toast({ variant: "info", title: "Removed from history." });
                    }}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {content}

      {saveOpen ? (
        <div className="fixed inset-0 z-40 bg-black/40 p-4" role="presentation" onClick={onCloseSave}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Save queue as group"
            className="mx-auto w-full max-w-md rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold">Save queue as group</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Creates a server group and adds the current queue items.
            </div>

            <div className="mt-4 space-y-3">
              <input
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                className={ui.control.base}
                placeholder="Group name…"
                autoFocus
                disabled={saveBusy}
              />
              <select
                value={saveVisibility}
                onChange={(e) => setSaveVisibility(e.target.value as GroupVisibility)}
                className={ui.control.base}
                disabled={saveBusy}
                aria-label="Group visibility"
              >
                <option value="private">Private</option>
                <option value="unlisted">Unlisted</option>
                <option value="public">Public</option>
              </select>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onCloseSave}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                  disabled={saveBusy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void onSaveAsGroup()}
                  className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                  disabled={saveBusy}
                >
                  {saveBusy ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {loadOpen ? (
        <div className="fixed inset-0 z-40 bg-black/40 p-4" role="presentation" onClick={onCloseLoad}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Load from group"
            className="mx-auto w-full max-w-md rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold">Load from group</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Appends published videos from a group into this queue.
            </div>

            <div className="mt-4 space-y-3">
              <input
                value={loadValue}
                onChange={(e) => setLoadValue(e.target.value)}
                className={ui.control.base}
                placeholder="Paste /playlists/&lt;id&gt; link or groupId…"
                autoFocus
                disabled={loadBusy}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onCloseLoad}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                  disabled={loadBusy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void onLoadFromGroup()}
                  className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                  disabled={loadBusy}
                >
                  {loadBusy ? "Loading…" : "Load"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
