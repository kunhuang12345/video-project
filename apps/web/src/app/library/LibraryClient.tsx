"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { apiPath } from "@/lib/apiBasePath";
import type { VideoListItem } from "@/lib/videoModels";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";
import VideoCard from "../_components/VideoCard";

type ContinueWatchingItem = VideoListItem & {
  positionSeconds: number;
  updatedAt: string;
};

type VideoApiItem = {
  videoId: string;
  title?: string;
  description?: string;
  status?: string;
  createdAt?: string;
  publishedAt?: string | null;
  thumbnailUrl?: string | null;
};

type WatchLaterApiItem = VideoApiItem;

type ContinueWatchingApiItem = VideoApiItem & {
  positionSeconds?: number;
  updatedAt?: string;
};

type WatchLaterListResponse = { items?: WatchLaterApiItem[] };
type ContinueWatchingListResponse = { items?: ContinueWatchingApiItem[] };

function normalizeVideoListItem(raw: VideoApiItem): VideoListItem {
  return {
    videoId: raw.videoId,
    title: raw.title ?? "Untitled",
    description: raw.description ?? "",
    status: raw.status ?? "unknown",
    createdAt: raw.createdAt,
    publishedAt: raw.publishedAt ?? null,
    thumbnailUrl: raw.thumbnailUrl ?? null,
  };
}

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const rounded = Math.floor(seconds);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function LibraryClient() {
  const router = useRouter();

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(
    () => (token ? bearerToken(token) : null),
    [token],
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [watchLater, setWatchLater] = useState<VideoListItem[] | null>(null);
  const [continueWatching, setContinueWatching] =
    useState<ContinueWatchingItem[] | null>(null);
  const [removingWatchLater, setRemovingWatchLater] = useState<string | null>(null);

  useEffect(() => {
    const stored = getStoredAuthToken();
    if (!stored) {
      router.replace(loginHref("/library"));
      return;
    }
    setToken(stored);
  }, [router]);

  const refresh = useCallback(async () => {
    if (!authHeader) return;
    setLoading(true);
    setError(null);
    try {
      const [wlRes, cwRes] = await Promise.all([
        fetch(apiPath("/v1/me/watch-later"), {
          headers: { accept: "application/json", Authorization: authHeader },
        }),
        fetch(apiPath("/v1/me/continue-watching"), {
          headers: { accept: "application/json", Authorization: authHeader },
        }),
      ]);

      if (wlRes.status === 401 || wlRes.status === 403 || cwRes.status === 401 || cwRes.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref("/library"));
        return;
      }

      const errors: string[] = [];
      if (wlRes.ok) {
        const wl = (await wlRes.json()) as WatchLaterListResponse;
        const items = Array.isArray(wl.items) ? wl.items : [];
        setWatchLater(items.filter((it) => Boolean(it?.videoId)).map(normalizeVideoListItem));
      } else {
        setWatchLater([]);
        errors.push(`Watch Later failed (${wlRes.status})`);
      }

      if (cwRes.ok) {
        const cw = (await cwRes.json()) as ContinueWatchingListResponse;
        const items = Array.isArray(cw.items) ? cw.items : [];
        const nextContinueWatching: ContinueWatchingItem[] = items.flatMap((raw) => {
          const pos = Number(raw.positionSeconds);
          if (!Number.isFinite(pos) || pos <= 0) return [];
          return [
            {
              ...normalizeVideoListItem(raw),
              positionSeconds: pos,
              updatedAt: raw.updatedAt ?? new Date().toISOString(),
            },
          ];
        });
        setContinueWatching(nextContinueWatching);
      } else {
        setContinueWatching([]);
        errors.push(`Continue Watching failed (${cwRes.status})`);
      }

      if (errors.length > 0) setError(errors.join(" · "));
    } catch (e) {
      setError((e as Error).message || "Failed to load library");
    } finally {
      setLoading(false);
    }
  }, [authHeader, router]);

  useEffect(() => {
    refresh().catch(() => setError("Failed to load library"));
  }, [refresh]);

  const removeFromWatchLater = useCallback(
    async (videoId: string) => {
      if (!authHeader) return;
      if (removingWatchLater) return;
      setError(null);
      setRemovingWatchLater(videoId);
      try {
        const res = await fetch(apiPath(`/v1/me/watch-later/${encodeURIComponent(videoId)}`), {
          method: "DELETE",
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          router.replace(loginHref("/library"));
          return;
        }

        if (!res.ok) {
          setError(`Remove failed: ${res.status}`);
          return;
        }

        setWatchLater((prev) => (prev ? prev.filter((it) => it.videoId !== videoId) : prev));
      } catch (e) {
        setError((e as Error).message || "Remove failed");
      } finally {
        setRemovingWatchLater(null);
      }
    },
    [authHeader, removingWatchLater, router],
  );

  if (!authHeader) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Library</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Your Watch Later list and Continue Watching progress.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/profile"
            className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Back to Profile
          </Link>
          <button
            type="button"
            onClick={() => refresh().catch(() => setError("Failed to refresh"))}
            className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-foreground">
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="h-40 animate-pulse rounded-2xl border border-border bg-muted" />
          <div className="h-40 animate-pulse rounded-2xl border border-border bg-muted" />
        </div>
      ) : (
        <div className="grid gap-6">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Continue Watching</h2>
              <span className="text-xs text-muted-foreground">
                {continueWatching?.length ?? 0} items
              </span>
            </div>
            {continueWatching && continueWatching.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {continueWatching.map((item) => (
                  <div key={item.videoId} className="space-y-2">
                    <VideoCard video={item} href={`/watch/${item.videoId}`} />
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Resume at {formatSeconds(item.positionSeconds)}</span>
                      <span>{new Date(item.updatedAt).toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-surface p-4 text-sm text-muted-foreground">
                Nothing to resume yet.
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Watch Later</h2>
              <span className="text-xs text-muted-foreground">
                {watchLater?.length ?? 0} items
              </span>
            </div>
            {watchLater && watchLater.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {watchLater.map((item) => (
                  <div key={item.videoId} className="space-y-2">
                    <VideoCard video={item} href={`/watch/${item.videoId}`} />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={removingWatchLater === item.videoId}
                        onClick={() =>
                          removeFromWatchLater(item.videoId).catch(() => setError("Remove failed"))
                        }
                        className="cursor-pointer rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-foreground transition enabled:hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {removingWatchLater === item.videoId ? "Removing…" : "Remove"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-surface p-4 text-sm text-muted-foreground">
                Your Watch Later list is empty.
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
