"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { clearWatchHistory, removeWatchHistory } from "@/lib/history";
import { useHybridList } from "@/lib/hybridList";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import type { VideoListItem } from "@/lib/videoModels";

type HistoryApiItem = {
  video?: unknown;
  watchedAt?: unknown;
  positionSeconds?: unknown;
};

type HistoryListItem = {
  video: VideoListItem;
  watchedAt: string;
  positionSeconds: number | null;
};

function normalizeHistoryItems(data: unknown): HistoryListItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const items = Array.isArray(raw.items) ? raw.items : [];

  return items.flatMap((it): HistoryListItem[] => {
    if (!it || typeof it !== "object") return [];
    const obj = it as HistoryApiItem;
    if (!obj.video || typeof obj.video !== "object") return [];
    const v = obj.video as VideoListItem;
    if (typeof v.videoId !== "string" || !v.videoId.trim()) return [];

    const watchedAt = typeof obj.watchedAt === "string" ? obj.watchedAt : null;
    if (!watchedAt) return [];

    const positionRaw =
      typeof obj.positionSeconds === "number"
        ? obj.positionSeconds
        : Number(obj.positionSeconds);
    const positionSeconds =
      Number.isFinite(positionRaw) && positionRaw >= 0 ? Math.floor(positionRaw) : null;

    return [{ video: v, watchedAt, positionSeconds }];
  });
}

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function buildQueryString(params: Record<string, string | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (!v) continue;
    sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function extractHistoryPaused(data: unknown): boolean | null {
  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  const user =
    obj.user && typeof obj.user === "object" ? (obj.user as Record<string, unknown>) : null;
  if (!user) return null;

  const raw = user.historyPaused ?? user.history_paused;
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return raw === 1;
  return null;
}

export default function HistoryClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const q = (searchParams.get("q") ?? "").trim();
  const historyPath = useMemo(
    () => `/history${buildQueryString({ q: q ? q : null })}`,
    [q],
  );

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);
  const [paused, setPaused] = useState<boolean | null>(null);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [pauseBlocked, setPauseBlocked] = useState(false);

  useEffect(() => {
    if (token) return;
    router.replace(loginHref(historyPath));
  }, [historyPath, router, token]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref(historyPath));
  }, [historyPath, router]);

  useEffect(() => {
    if (!authHeader) return;
    if (pauseBlocked) return;

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath("/v1/auth/me"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }

        if (!res.ok) return;

        const data = (await res.json().catch(() => null)) as unknown;
        const next = extractHistoryPaused(data);
        if (next === null) return;
        queueMicrotask(() => setPaused(next));
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    })();

    return () => ac.abort();
  }, [authHeader, onUnauthorized, pauseBlocked]);

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    return params.toString();
  }, [q]);

  const list = useHybridList<HistoryListItem>({
    enabled: Boolean(authHeader),
    key: `history:${q}:${Boolean(authHeader)}`,
    endpoint: "/v1/me/history",
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized,
    extractItems: normalizeHistoryItems,
    notFoundMessage: "History isn’t available yet.",
  });

  const [removedById, setRemovedById] = useState<Record<string, boolean>>({});
  const [removeBusyById, setRemoveBusyById] = useState<Record<string, boolean>>({});
  const [clearBusy, setClearBusy] = useState(false);

  useEffect(() => {
    setRemovedById({});
    setRemoveBusyById({});
    setClearBusy(false);
    setPauseBusy(false);
  }, [q]);

  const visibleItems = useMemo(
    () => list.items.filter((it) => !removedById[it.video.videoId]),
    [list.items, removedById],
  );

  const onSubmitSearch = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const next = (e.currentTarget.elements.namedItem("q") as HTMLInputElement | null)?.value ?? "";
      router.replace(`/history${buildQueryString({ q: next.trim() ? next.trim() : null })}`);
    },
    [router],
  );

  const onRemove = useCallback(
    async (videoId: string) => {
      if (!authHeader) return;
      if (removeBusyById[videoId]) return;

      setRemoveBusyById((prev) => ({ ...prev, [videoId]: true }));
      try {
        const res = await fetch(apiPath(`/v1/me/history/${encodeURIComponent(videoId)}`), {
          method: "DELETE",
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }
        if (res.status === 404) throw new Error("NOT_AVAILABLE");
        if (!res.ok) throw new Error(`Remove failed: ${res.status}`);

        setRemovedById((prev) => ({ ...prev, [videoId]: true }));
        removeWatchHistory(videoId);
        toast({ variant: "info", title: "Removed from history." });
      } catch (e) {
        const msg = (e as Error).message;
        toast({
          variant: "error",
          title: "Remove failed.",
          description:
            msg === "NOT_AVAILABLE" ? "History isn’t available yet." : msg || "Request failed",
        });
      } finally {
        setRemoveBusyById((prev) => {
          const next = { ...prev };
          delete next[videoId];
          return next;
        });
      }
    },
    [authHeader, onUnauthorized, removeBusyById, toast],
  );

  const onClearAll = useCallback(async () => {
    if (!authHeader) return;
    if (clearBusy) return;
    if (!confirm("Clear all history?")) return;

    setClearBusy(true);
    try {
      const res = await fetch(apiPath("/v1/me/history"), {
        method: "DELETE",
        headers: { accept: "application/json", Authorization: authHeader },
      });

      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      if (res.status === 404) throw new Error("NOT_AVAILABLE");
      if (!res.ok) throw new Error(`Clear failed: ${res.status}`);

      setRemovedById(
        visibleItems.reduce<Record<string, boolean>>((acc, it) => {
          acc[it.video.videoId] = true;
          return acc;
        }, {}),
      );
      clearWatchHistory();
      toast({ variant: "info", title: "History cleared." });
    } catch (e) {
      const msg = (e as Error).message;
      toast({
        variant: "error",
        title: "Clear failed.",
        description:
          msg === "NOT_AVAILABLE" ? "History isn’t available yet." : msg || "Request failed",
      });
    } finally {
      setClearBusy(false);
    }
  }, [authHeader, clearBusy, onUnauthorized, toast, visibleItems]);

  const onTogglePaused = useCallback(async () => {
    if (!authHeader) return;
    if (pauseBusy) return;
    if (pauseBlocked) return;

    const nextPaused = paused !== true;
    setPauseBusy(true);
    try {
      const res = await fetch(apiPath("/v1/me/history/pause"), {
        method: nextPaused ? "PUT" : "DELETE",
        headers: { accept: "application/json", Authorization: authHeader },
      });

      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }

      if (res.status === 404) {
        setPauseBlocked(true);
        throw new Error("NOT_AVAILABLE");
      }

      if (!res.ok) throw new Error(`Request failed: ${res.status}`);

      setPaused(nextPaused);
      toast({
        variant: "info",
        title: nextPaused ? "History recording paused." : "History recording resumed.",
      });
    } catch (e) {
      const msg = (e as Error).message;
      toast({
        variant: "error",
        title: "Update failed.",
        description: msg === "NOT_AVAILABLE" ? "History controls aren’t available yet." : msg,
      });
    } finally {
      setPauseBusy(false);
    }
  }, [authHeader, onUnauthorized, pauseBlocked, pauseBusy, paused, toast]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">History</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Recently watched videos (server-side). Search and pagination keep URL state.
          </p>
          {paused === true ? (
            <p className="mt-2 text-sm text-muted-foreground">
              Recording is paused. Watched videos won’t be added to history.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void onTogglePaused()}
            disabled={pauseBusy || pauseBlocked}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            {pauseBusy ? "Saving…" : paused === true ? "Resume recording" : "Pause recording"}
          </button>
          <button
            type="button"
            onClick={() => void onClearAll()}
            disabled={clearBusy || visibleItems.length === 0}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            {clearBusy ? "Clearing…" : "Clear all"}
          </button>
          <Link href="/" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Back to Browse
          </Link>
        </div>
      </div>

      <form onSubmit={onSubmitSearch} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search history…"
          className={cx(ui.control.base, "sm:flex-1")}
        />
        <button type="submit" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
          Search
        </button>
        {q ? (
          <Link
            href="/history"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Clear
          </Link>
        ) : null}
      </form>

      {list.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className={cx("h-56", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState title="Couldn’t load history" message={list.error} />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title={q ? "No matches" : "No history yet"}
          description={
            q
              ? `No watched videos matched “${q}”.`
              : "Watch a video while logged in to start building server-side history."
          }
        />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {visibleItems.map((item) => {
              const watchedAtLabel = (() => {
                try {
                  return new Date(item.watchedAt).toLocaleString();
                } catch {
                  return item.watchedAt;
                }
              })();
              return (
                <div key={item.video.videoId} className="space-y-2">
                  <VideoCard
                    video={item.video}
                    href={`/watch/${encodeURIComponent(item.video.videoId)}`}
                    showStatus={false}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate">
                      Watched {watchedAtLabel}
                      {item.positionSeconds !== null ? ` • at ${formatSeconds(item.positionSeconds)}` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onRemove(item.video.videoId)}
                      disabled={Boolean(removeBusyById[item.video.videoId])}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      {removeBusyById[item.video.videoId] ? "Removing…" : "Remove"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {list.hasMore ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={list.loadMore}
                disabled={list.loadingMore}
                className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
              >
                {list.loadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
