"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import VideoCover from "@/app/_components/VideoCover";
import { apiPath } from "@/lib/apiBasePath";
import { useHybridList } from "@/lib/hybridList";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type Video = {
  videoId: string;
  title: string;
  description: string;
  status: string;
  publishedAt?: string | null;
  createdAt?: string;
};

type PlaybackUrlResponse = {
  url: string;
  expiresAt: string;
};

type WatchProgressResponse = {
  videoId: string;
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: string;
};

type WatchLaterListResponse = { items?: Array<{ videoId: string }> };

type AutoplayState = "idle" | "playing" | "muted" | "blocked";

const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const PLAYBACK_RATE_STORAGE_KEY = "vedio.playbackRate";

function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function MoreVideoRow({ video }: { video: VideoListItem }) {
  return (
    <Link
      href={`/watch/${encodeURIComponent(video.videoId)}`}
      className="group flex gap-3 rounded-2xl border border-border bg-surface p-3 transition hover:border-muted-foreground/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="w-32 shrink-0 overflow-hidden rounded-xl border border-border bg-surface-2 sm:w-40">
        <VideoCover thumbnailUrl={video.thumbnailUrl} />
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{video.title}</div>
        <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
          {video.description || "—"}
        </div>
        <div className="mt-3 text-xs text-muted-foreground group-hover:text-foreground">
          Watch →
        </div>
      </div>
    </Link>
  );
}

export default function WatchClient({ videoId }: { videoId: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<Video | null>(null);
  const [playback, setPlayback] = useState<PlaybackUrlResponse | null>(null);

  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const playbackRateHydratedRef = useRef(false);

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(
    () => (token ? bearerToken(token) : null),
    [token],
  );
  const [isAdmin, setIsAdmin] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [autoplay, setAutoplay] = useState<AutoplayState>("idle");
  const userPausedRef = useRef(false);

  const [resumeAt, setResumeAt] = useState<number | null>(null);
  const resumeAppliedRef = useRef(false);
  const lastProgressSentAtRef = useRef(0);
  const lastProgressSentPosRef = useRef(0);

  const [watchLater, setWatchLater] = useState<boolean | null>(null);
  const [watchLaterBusy, setWatchLaterBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const moreVideos = useHybridList<VideoListItem>({
    enabled: true,
    key: `watch-more:${videoId}`,
    endpoint: "/v1/videos",
    baseQuery: "",
    pageSize: 12,
    maxLimit: 60,
    extractItems: extractVideoItems,
  });

  const moreVideoItems = useMemo(() => {
    const filtered = moreVideos.items.filter((v) => v.videoId !== videoId);
    return filtered.slice(0, 10);
  }, [moreVideos.items, videoId]);

  const showMoreRail = useMemo(
    () => !moreVideos.error && (moreVideos.loading || moreVideoItems.length > 0),
    [moreVideoItems.length, moreVideos.error, moreVideos.loading],
  );

  useEffect(() => {
    const stored = getStoredAuthToken();
    if (!stored) return;
    setToken(stored);
  }, []);

  useEffect(() => {
    if (!authHeader) {
      setIsAdmin(false);
      return;
    }

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath("/v1/auth/me"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          setIsAdmin(false);
          return;
        }

        if (!res.ok) {
          setIsAdmin(false);
          return;
        }

        const data = (await res.json()) as unknown;
        const user =
          data && typeof data === "object" && "user" in data
            ? (data as { user?: unknown }).user
            : null;
        const raw =
          user && typeof user === "object" ? (user as Record<string, unknown>) : null;
        const admin =
          raw &&
          (raw.isAdmin === true ||
            raw.is_admin === true ||
            raw.isAdmin === 1 ||
            raw.is_admin === 1);
        setIsAdmin(Boolean(admin));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setIsAdmin(false);
        }
      }
    })();

    return () => ac.abort();
  }, [authHeader]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PLAYBACK_RATE_STORAGE_KEY);
      const n = raw == null ? NaN : Number(raw);
      if (Number.isFinite(n) && PLAYBACK_RATES.includes(n as (typeof PLAYBACK_RATES)[number])) {
        setPlaybackRate(n);
      }
    } catch {
      // ignore storage failures
    } finally {
      playbackRateHydratedRef.current = true;
    }
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (!Number.isFinite(playbackRate) || playbackRate <= 0) return;
    el.playbackRate = playbackRate;
  }, [playback?.url, playbackRate]);

  useEffect(() => {
    if (!playbackRateHydratedRef.current) return;
    if (!Number.isFinite(playbackRate) || playbackRate <= 0) return;
    try {
      localStorage.setItem(PLAYBACK_RATE_STORAGE_KEY, String(playbackRate));
    } catch {
      // ignore storage failures
    }
  }, [playbackRate]);

  const refreshPlaybackUrl = useCallback(async () => {
    const res = await fetch(
      apiPath(`/v1/videos/${encodeURIComponent(videoId)}/playback-url`),
      {
        headers: { accept: "application/json" },
      },
    );
    if (!res.ok) throw new Error(`Playback URL failed: ${res.status}`);
    const data = (await res.json()) as PlaybackUrlResponse;
    setPlayback(data);
  }, [videoId]);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        setLoading(true);
        setError(null);

        const [videoRes, playbackRes] = await Promise.all([
          fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}`), {
            signal: ac.signal,
            headers: { accept: "application/json" },
          }),
          fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/playback-url`), {
            signal: ac.signal,
            headers: { accept: "application/json" },
          }),
        ]);

        if (!videoRes.ok) throw new Error(`Video load failed: ${videoRes.status}`);
        if (!playbackRes.ok) throw new Error(`Playback URL failed: ${playbackRes.status}`);

        setVideo((await videoRes.json()) as Video);
        setPlayback((await playbackRes.json()) as PlaybackUrlResponse);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load video");
        }
      } finally {
        setLoading(false);
      }
    })();
    return () => ac.abort();
  }, [videoId]);

  const fetchResume = useCallback(async () => {
    if (!authHeader) return;
    try {
      const res = await fetch(
        apiPath(`/v1/me/watch-progress/${encodeURIComponent(videoId)}`),
        {
          headers: { accept: "application/json", Authorization: authHeader },
        },
      );
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        return;
      }
      if (res.status === 404) {
        setResumeAt(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as WatchProgressResponse;
      if (Number.isFinite(data.positionSeconds) && data.positionSeconds > 0) {
        setResumeAt(data.positionSeconds);
      }
    } catch {
      // ignore
    }
  }, [authHeader, videoId]);

  const fetchWatchLater = useCallback(async () => {
    if (!authHeader) return;
    try {
      const res = await fetch(apiPath("/v1/me/watch-later?limit=200"), {
        headers: { accept: "application/json", Authorization: authHeader },
      });
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        setWatchLater(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as WatchLaterListResponse;
      const items = Array.isArray(data.items) ? data.items : [];
      setWatchLater(items.some((it) => it?.videoId === videoId));
    } catch {
      // ignore
    }
  }, [authHeader, videoId]);

  useEffect(() => {
    setNotice(null);
    resumeAppliedRef.current = false;
    setResumeAt(null);
    setWatchLater(null);
    if (!authHeader) return;
    fetchResume().catch(() => {
      // ignore
    });
    fetchWatchLater().catch(() => {
      // ignore
    });
  }, [authHeader, fetchResume, fetchWatchLater, videoId]);

  const sendProgress = useCallback(
    async (positionSeconds: number, durationSeconds: number) => {
      if (!authHeader) return;
      if (!Number.isFinite(positionSeconds) || !Number.isFinite(durationSeconds)) return;
      const pos = Math.max(0, Math.floor(positionSeconds));
      const dur = Math.max(1, Math.floor(durationSeconds));

      try {
        const res = await fetch(
          apiPath(`/v1/me/watch-progress/${encodeURIComponent(videoId)}`),
          {
            method: "PUT",
            headers: {
              "content-type": "application/json",
              accept: "application/json",
              Authorization: authHeader,
            },
            body: JSON.stringify({ positionSeconds: pos, durationSeconds: dur }),
          },
        );
        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          return;
        }
        if (!res.ok) return;

        lastProgressSentAtRef.current = Date.now();
        lastProgressSentPosRef.current = pos;
      } catch {
        // ignore
      }
    },
    [authHeader, videoId],
  );

  useEffect(() => {
    if (!authHeader) return;
    const interval = window.setInterval(() => {
      const el = videoRef.current;
      if (!el) return;
      if (!Number.isFinite(el.duration) || el.duration <= 0) return;
      if (!Number.isFinite(el.currentTime)) return;

      const now = Date.now();
      if (now - lastProgressSentAtRef.current < 9_000) return;
      const pos = el.currentTime;
      if (Math.abs(pos - lastProgressSentPosRef.current) < 1) return;
      void sendProgress(pos, el.duration);
    }, 10_000);
    return () => window.clearInterval(interval);
  }, [authHeader, sendProgress]);

  const flushProgress = useCallback(() => {
    if (!authHeader) return;
    const el = videoRef.current;
    if (!el) return;
    if (!Number.isFinite(el.duration) || el.duration <= 0) return;
    if (!Number.isFinite(el.currentTime)) return;

    const now = Date.now();
    const pos = el.currentTime;
    if (
      now - lastProgressSentAtRef.current < 3_000 &&
      Math.abs(pos - lastProgressSentPosRef.current) < 1
    ) {
      return;
    }
    void sendProgress(pos, el.duration);
  }, [authHeader, sendProgress]);

  useEffect(() => {
    if (!authHeader) return;

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushProgress();
    };
    const onPageHide = () => flushProgress();

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [authHeader, flushProgress]);

  const attemptAutoplay = useCallback(async () => {
    const el = videoRef.current;
    if (!el) return;
    if (userPausedRef.current) return;

    try {
      el.muted = false;
      await el.play();
      setAutoplay("playing");
      return;
    } catch (e) {
      const name = (e as Error).name || "";
      if (name !== "NotAllowedError") {
        setAutoplay("blocked");
        return;
      }
    }

    try {
      el.muted = true;
      await el.play();
      setAutoplay("muted");
    } catch {
      setAutoplay("blocked");
    }
  }, []);

  useEffect(() => {
    setAutoplay("idle");
    userPausedRef.current = false;
    if (!playback?.url) return;
    void attemptAutoplay();
  }, [attemptAutoplay, playback?.url]);

  const onLoadedMetadata = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;

    if (!resumeAppliedRef.current && resumeAt && resumeAt > 0) {
      const safe = Math.max(0, Math.min(resumeAt, Math.max(0, el.duration - 2)));
      if (Number.isFinite(safe) && safe > 0) {
        el.currentTime = safe;
        setNotice(`Resumed at ${formatSeconds(safe)}.`);
      }
      resumeAppliedRef.current = true;
    }
  }, [resumeAt]);

  const onPlay = useCallback(() => {
    setAutoplay((prev) => (prev === "idle" ? "playing" : prev));
  }, []);

  const onPause = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.ended) return;
    userPausedRef.current = true;
    flushProgress();
  }, [flushProgress]);

  const onEnded = useCallback(() => {
    const el = videoRef.current;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    void sendProgress(el.duration, el.duration);
  }, [sendProgress]);

  const toggleWatchLater = useCallback(async () => {
    if (!authHeader) return;
    if (watchLaterBusy) return;

    const next = !(watchLater === true);
    setWatchLaterBusy(true);
    setNotice(null);

    try {
      const res = await fetch(apiPath(`/v1/me/watch-later/${encodeURIComponent(videoId)}`), {
        method: next ? "PUT" : "DELETE",
        headers: { accept: "application/json", Authorization: authHeader },
      });
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        setWatchLater(null);
        return;
      }
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      setWatchLater(next);
      setNotice(next ? "Added to Watch Later." : "Removed from Watch Later.");
    } catch (e) {
      setNotice((e as Error).message || "Action failed");
    } finally {
      setWatchLaterBusy(false);
    }
  }, [authHeader, videoId, watchLater, watchLaterBusy]);

  const startOver = useCallback(() => {
    if (!authHeader) return;
    const el = videoRef.current;
    if (!el) return;
    if (!Number.isFinite(el.duration) || el.duration <= 0) return;

    el.currentTime = 0;
    setResumeAt(null);
    resumeAppliedRef.current = true;
    setNotice("Restarted from the beginning.");
    void sendProgress(0, el.duration);
  }, [authHeader, sendProgress]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-72 animate-pulse rounded-lg bg-muted" />
        <div className="aspect-video w-full animate-pulse rounded-2xl border border-border bg-muted" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-5">
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
          <div className="text-sm font-medium">Couldn’t load this video</div>
          <div className="mt-1 text-sm text-muted-foreground">{error}</div>
          <div className="mt-4 flex gap-2">
            <Link
              href="/"
              className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Back
            </Link>
            <button
              type="button"
              onClick={() => location.reload()}
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Reload
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!video || !playback) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-6">
        <div className="text-sm text-muted-foreground">Missing data.</div>
      </div>
    );
  }

  return (
    <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6 lg:space-y-0">
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{video.title}</h1>
              <span className="rounded-full border border-border bg-surface px-2 py-1 text-[10px] font-medium text-muted-foreground">
                {video.status === "published" ? "Published" : "Unlisted"}
              </span>
            </div>
            {video.description ? (
              <div className="text-sm text-muted-foreground">{video.description}</div>
            ) : null}
            {authHeader && resumeAt && resumeAt > 0 ? (
              <div className="text-xs text-muted-foreground">
                Resume available at{" "}
                <span className="text-foreground">{formatSeconds(resumeAt)}</span>.
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            {authHeader ? (
              <button
                type="button"
                onClick={() => void toggleWatchLater()}
                disabled={watchLaterBusy}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                {watchLater === true ? "★ Saved" : "☆ Watch later"}
              </button>
            ) : (
              <Link
                href={`/login?next=${encodeURIComponent(`/watch/${encodeURIComponent(videoId)}`)}`}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Log in to save
              </Link>
            )}
            <label className="sr-only" htmlFor="watch-playback-rate">
              Playback speed
            </label>
            <select
              id="watch-playback-rate"
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={String(playbackRate)}
              onChange={(e) => setPlaybackRate(Number(e.target.value))}
            >
              {PLAYBACK_RATES.map((rate) => (
                <option key={rate} value={String(rate)}>
                  {rate}×
                </option>
              ))}
            </select>
            {authHeader && resumeAt && resumeAt > 0 ? (
              <button
                type="button"
                onClick={startOver}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Start over
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => refreshPlaybackUrl().catch((e) => setError(String(e)))}
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Refresh link
            </button>
          </div>
        </div>

        {notice ? (
          <div className="rounded-2xl border border-border bg-surface p-4 text-sm text-foreground">
            {notice}
          </div>
        ) : null}

        {video.status !== "published" ? (
          <div className="rounded-2xl border border-border bg-surface p-4 text-sm text-foreground">
            <div className="font-medium">Unlisted</div>
            <div className="mt-1 text-muted-foreground">
              Anyone with the link can watch. It won’t appear on Browse/Search until an
              admin publishes it.
              {isAdmin ? (
                <>
                  {" "}
                  Publish in{" "}
                  <Link
                    className="text-foreground underline underline-offset-4 hover:opacity-90"
                    href="/admin"
                  >
                    Admin
                  </Link>
                  .
                </>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="relative overflow-hidden rounded-2xl border border-border bg-black">
          <video
            ref={videoRef}
            key={playback.url}
            controls
            playsInline
            preload="metadata"
            className="aspect-video w-full"
            src={playback.url}
            onLoadedMetadata={onLoadedMetadata}
            onPlay={onPlay}
            onPause={onPause}
            onEnded={onEnded}
          />

          {autoplay === "blocked" ? (
            <div className="absolute inset-0 grid place-items-center bg-black/40 p-6">
              <button
                type="button"
                onClick={() => {
                  userPausedRef.current = false;
                  void attemptAutoplay();
                }}
                className="rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-accent-foreground shadow-sm transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Click to play
              </button>
            </div>
          ) : null}
        </div>

        {autoplay === "muted" ? (
          <div className="rounded-2xl border border-border bg-surface p-4 text-xs text-muted-foreground">
            Playing muted (browser autoplay policy).
          </div>
        ) : null}

        <div className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <div>
            Playback URL expires at{" "}
            <span className="text-foreground">{playback.expiresAt}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/upload"
              className="rounded-lg bg-accent px-3 py-2 text-xs font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Upload another
            </Link>
            <Link
              href="/"
              className="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Back to Browse
            </Link>
          </div>
        </div>
      </div>

      {showMoreRail ? (
        <aside className="space-y-4 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-auto lg:pr-1">
          <div className="flex items-baseline justify-between gap-3">
            <div className="text-sm font-semibold">More videos</div>
            <div className="text-xs text-muted-foreground">Latest</div>
          </div>
          {moreVideos.loading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-2xl border border-border bg-muted"
                />
              ))}
            </div>
          ) : moreVideoItems.length === 0 ? null : (
            <div className="space-y-3">
              {moreVideoItems.map((v) => (
                <MoreVideoRow key={v.videoId} video={v} />
              ))}
              {moreVideos.hasMore ? (
                <button
                  type="button"
                  onClick={moreVideos.loadMore}
                  disabled={moreVideos.loadingMore}
                  className="w-full rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {moreVideos.loadingMore ? "Loading…" : "Load more"}
                </button>
              ) : null}
            </div>
          )}
        </aside>
      ) : null}
    </div>
  );
}
