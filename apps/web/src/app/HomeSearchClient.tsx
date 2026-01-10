"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import GroupCard from "@/app/_components/GroupCard";
import VideoCard from "@/app/_components/VideoCard";
import VideoSortToggle from "@/app/_components/VideoSortToggle";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem } from "@/lib/groupModels";
import { useHybridList } from "@/lib/hybridList";
import { parseVideoSort, sortToParam, type VideoSort } from "@/lib/p5Discoverability";
import { replaceQueue } from "@/lib/queue";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type ViewMode = "videos" | "groups";
type DurationFilter = "" | "short" | "medium" | "long";
type UploadedFilter = "" | "today" | "week" | "month" | "year";

const PAGE_SIZE = 24;
const MAX_LIMIT = 100;
const PLAY_ALL_LIMIT = 25;

type ContinueWatchingItem = VideoListItem & {
  positionSeconds: number;
  durationSeconds: number;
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
  creatorUserId?: string | null;
  creatorDisplayName?: string | null;
  creatorAvatarUrl?: string | null;
  viewCount?: number | null;
  likeCount?: number | null;
  likedByMe?: boolean;
  tags?: string[] | null;
};

type WatchLaterListResponse = { items?: VideoApiItem[] };
type ContinueWatchingListResponse = { items?: (VideoApiItem & { positionSeconds?: number; durationSeconds?: number; updatedAt?: string })[] };

type FeaturedData = { videos: VideoListItem[]; groups: GroupListItem[] };

function normalizeVideoListItem(raw: VideoApiItem): VideoListItem {
  return {
    videoId: raw.videoId,
    title: raw.title ?? "Untitled",
    description: raw.description ?? "",
    status: raw.status ?? "unknown",
    createdAt: raw.createdAt,
    publishedAt: raw.publishedAt ?? null,
    thumbnailUrl: raw.thumbnailUrl ?? null,
    creatorUserId: raw.creatorUserId ?? null,
    creatorDisplayName: raw.creatorDisplayName ?? null,
    creatorAvatarUrl: raw.creatorAvatarUrl ?? null,
    viewCount: (() => {
      const n = typeof raw.viewCount === "number" ? raw.viewCount : Number(raw.viewCount);
      if (!Number.isFinite(n) || n < 0) return null;
      return Math.floor(n);
    })(),
    likeCount: (() => {
      const n = typeof raw.likeCount === "number" ? raw.likeCount : Number(raw.likeCount);
      if (!Number.isFinite(n) || n < 0) return null;
      return Math.floor(n);
    })(),
    likedByMe: typeof raw.likedByMe === "boolean" ? raw.likedByMe : undefined,
    tags: Array.isArray(raw.tags) ? raw.tags : null,
  };
}

function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const rounded = Math.floor(seconds);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function buildQueryString(params: Record<string, string | null | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (!v) continue;
    sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

function parseDurationFilter(raw: string | null): DurationFilter {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "short" || v === "medium" || v === "long" ? v : "";
}

function parseUploadedFilter(raw: string | null): UploadedFilter {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "today" || v === "week" || v === "month" || v === "year" ? v : "";
}


export default function HomeSearchClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const q = (searchParams.get("q") ?? "").trim();
  const viewParam = (searchParams.get("view") ?? "videos").toLowerCase();
  const view: ViewMode = viewParam === "groups" ? "groups" : "videos";
  const sort: VideoSort = parseVideoSort(searchParams.get("sort"));
  const duration: DurationFilter = parseDurationFilter(searchParams.get("duration"));
  const uploaded: UploadedFilter = parseUploadedFilter(searchParams.get("uploaded"));
  const play = (searchParams.get("play") ?? "").trim();
  const playRequested = play === "1";

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    queueMicrotask(() => {
      setToken(getStoredAuthToken());
    });
  }, []);

  const [featured, setFeatured] = useState<FeaturedData | null>(null);
  const [featuredLoading, setFeaturedLoading] = useState(false);
  const [featuredSupported, setFeaturedSupported] = useState(true);

  useEffect(() => {
    if (q) {
      setFeatured(null);
      return;
    }
    if (!featuredSupported) return;

    const ac = new AbortController();
    (async () => {
      try {
        setFeaturedLoading(true);
        const res = await fetch(apiPath("/v1/featured"), {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });

        if (res.status === 404) {
          setFeaturedSupported(false);
          setFeatured(null);
          return;
        }

        if (!res.ok) {
          setFeatured(null);
          return;
        }

        const data = (await res.json()) as unknown;
        const videos = extractVideoItems(data);
        const groups = extractGroupItems(data);
        setFeatured({ videos, groups });
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setFeatured(null);
      } finally {
        setFeaturedLoading(false);
      }
    })();

    return () => ac.abort();
  }, [featuredSupported, q]);

  const setUrlState = useCallback(
    (next: {
      q: string;
      view: ViewMode;
      sort: VideoSort;
      duration: DurationFilter;
      uploaded: UploadedFilter;
    }) => {
      router.push(
        `/${buildQueryString({
          q: next.q.trim() ? next.q.trim() : null,
          view: next.view !== "videos" ? next.view : null,
          sort: next.view === "videos" ? sortToParam(next.sort) : null,
          duration: next.view === "videos" && next.duration ? next.duration : null,
          uploaded: next.view === "videos" && next.uploaded ? next.uploaded : null,
        })}`,
      );
    },
    [router],
  );

  const videoBaseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    const sortParam = sortToParam(sort);
    if (sortParam) params.set("sort", sortParam);
    if (duration) params.set("duration", duration);
    if (uploaded) params.set("uploaded", uploaded);
    return params.toString();
  }, [duration, q, sort, uploaded]);

  const videoListHeaders = useMemo(
    () => (authHeader ? { Authorization: authHeader } : undefined),
    [authHeader],
  );

  const groupBaseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    return params.toString();
  }, [q]);

  const videoList = useHybridList<VideoListItem>({
    enabled: view === "videos",
    key: `videos:${q}:${sort}:${duration}:${uploaded}:${Boolean(authHeader)}`,
    endpoint: "/v1/videos",
    baseQuery: videoBaseQuery,
    pageSize: PAGE_SIZE,
    maxLimit: MAX_LIMIT,
    headers: videoListHeaders,
    extractItems: extractVideoItems,
  });

  const videoItems = videoList.items;
  const videoLoading = videoList.loading;
  const videoLoadingMore = videoList.loadingMore;
  const videoHasMore = videoList.hasMore;
  const videoLoadMore = videoList.loadMore;

  const trendingEnabled = view === "videos" && !q && sort === "new";
  const trendingList = useHybridList<VideoListItem>({
    enabled: trendingEnabled,
    key: "trending",
    endpoint: "/v1/videos",
    baseQuery: "sort=views",
    pageSize: 12,
    maxLimit: 12,
    extractItems: extractVideoItems,
  });

  const newReleasesEnabled = view === "videos" && !q;
  const newReleasesList = useHybridList<VideoListItem>({
    enabled: newReleasesEnabled,
    key: "new-releases-shelf",
    endpoint: "/v1/videos",
    baseQuery: "sort=new&publishedWithinDays=7",
    pageSize: 12,
    maxLimit: 12,
    extractItems: extractVideoItems,
  });

  const subscriptionsEnabled = view === "videos" && !q && Boolean(authHeader);
  const subscriptionsList = useHybridList<VideoListItem>({
    enabled: subscriptionsEnabled,
    key: `subscriptions-shelf:${Boolean(authHeader)}`,
    endpoint: "/v1/me/subscriptions",
    baseQuery: "",
    pageSize: 12,
    maxLimit: 12,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized: () => {
      clearStoredAuthToken();
      setToken(null);
    },
    extractItems: extractVideoItems,
    notFoundMessage: "Subscriptions aren’t available yet.",
  });

  const groupList = useHybridList<GroupListItem>({
    enabled: view === "groups",
    key: `groups:${q}`,
    endpoint: "/v1/groups",
    baseQuery: groupBaseQuery,
    pageSize: PAGE_SIZE,
    maxLimit: MAX_LIMIT,
    notFoundMessage: "Groups aren’t available yet.",
    extractItems: extractGroupItems,
  });

  const active = view === "videos" ? videoList : groupList;
  const hasMore = active.hasMore;
  const loading = active.loading;
  const loadingMore = active.loadingMore;
  const loadMore = active.loadMore;
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasMore || loading || loadingMore) return;
    const el = sentinelRef.current;
    if (!el) return;

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          loadMore();
        }
      },
      { rootMargin: "600px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [
    hasMore,
    loading,
    loadingMore,
    loadMore,
  ]);

  const header = useMemo(() => {
    if (view === "videos") return q ? "Search videos" : "Browse videos";
    return q ? "Search groups" : "Browse groups";
  }, [q, view]);

  const helper = useMemo(() => {
    if (view === "videos") {
      return q
        ? "Published videos only. Shareable URL via q + view."
        : "Published videos only. Uploads are unlisted until an admin publishes them.";
    }
    return "Groups are curated collections of published videos.";
  }, [q, view]);

  const playAllPendingRef = useRef(false);
  const playAllRunRef = useRef(false);
  const playAllLoadMoreIssuedRef = useRef(false);

  useEffect(() => {
    playAllPendingRef.current = false;
    playAllRunRef.current = false;
    playAllLoadMoreIssuedRef.current = false;
  }, [q, sort, view]);

  const executePlayAll = useCallback(() => {
    const candidates = videoItems.slice(0, PLAY_ALL_LIMIT);
    if (candidates.length === 0) {
      toast({ variant: "error", title: "No results to play." });
      playAllPendingRef.current = false;
      return;
    }

    replaceQueue(
      candidates.map((v) => ({
        videoId: v.videoId,
        title: v.title,
        thumbnailUrl: v.thumbnailUrl ?? null,
      })),
    );

    playAllRunRef.current = true;
    playAllPendingRef.current = false;
    playAllLoadMoreIssuedRef.current = false;

    if (playRequested) {
      router.replace(
        `/${buildQueryString({
          q: q.trim() ? q.trim() : null,
          view: view !== "videos" ? view : null,
          sort: view === "videos" ? sortToParam(sort) : null,
        })}`,
      );
    }
    router.push(`/watch/${encodeURIComponent(candidates[0].videoId)}`);
  }, [playRequested, q, router, sort, toast, videoItems, view]);

  useEffect(() => {
    if (view !== "videos") return;
    if (!q) return;
    if (!playRequested && !playAllPendingRef.current) return;
    if (playAllRunRef.current) return;

    if (videoLoading && videoItems.length === 0) return;
    if (videoItems.length === 0) return;

    if (
      videoItems.length < PLAY_ALL_LIMIT &&
      videoHasMore &&
      !videoLoadingMore &&
      !playAllLoadMoreIssuedRef.current
    ) {
      playAllLoadMoreIssuedRef.current = true;
      videoLoadMore();
      return;
    }

    executePlayAll();
  }, [
    executePlayAll,
    playRequested,
    q,
    videoHasMore,
    videoItems.length,
    videoLoading,
    videoLoadingMore,
    videoLoadMore,
    view,
  ]);

  const railsEnabled = Boolean(authHeader) && view === "videos" && !q;
  const [watchLaterRail, setWatchLaterRail] = useState<VideoListItem[] | null>(null);
  const [continueRail, setContinueRail] = useState<ContinueWatchingItem[] | null>(null);
  const [railsLoading, setRailsLoading] = useState(false);
  const [railsError, setRailsError] = useState<string | null>(null);

  useEffect(() => {
    if (!railsEnabled) return;

    const ac = new AbortController();
    (async () => {
      try {
        setRailsLoading(true);
        setRailsError(null);

        const [wlRes, cwRes] = await Promise.all([
          fetch(apiPath("/v1/me/watch-later?limit=10"), {
            signal: ac.signal,
            headers: { accept: "application/json", Authorization: authHeader as string },
          }),
          fetch(apiPath("/v1/me/continue-watching?limit=10"), {
            signal: ac.signal,
            headers: { accept: "application/json", Authorization: authHeader as string },
          }),
        ]);

        if (wlRes.status === 401 || wlRes.status === 403 || cwRes.status === 401 || cwRes.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          setWatchLaterRail(null);
          setContinueRail(null);
          return;
        }

        const errors: string[] = [];

        if (wlRes.ok) {
          const wl = (await wlRes.json()) as WatchLaterListResponse;
          const items = Array.isArray(wl.items) ? wl.items : [];
          setWatchLaterRail(items.filter((it) => Boolean(it?.videoId)).map(normalizeVideoListItem));
        } else {
          setWatchLaterRail([]);
          errors.push(`Watch Later (${wlRes.status})`);
        }

        if (cwRes.ok) {
          const cw = (await cwRes.json()) as ContinueWatchingListResponse;
          const items = Array.isArray(cw.items) ? cw.items : [];
          const next = items.flatMap((raw) => {
            const pos = Number(raw.positionSeconds);
            const dur = Number(raw.durationSeconds);
            if (!Number.isFinite(pos) || pos <= 0) return [];
            if (!Number.isFinite(dur) || dur <= 0) return [];
            return [
              {
                ...normalizeVideoListItem(raw),
                positionSeconds: Math.floor(pos),
                durationSeconds: Math.max(1, Math.floor(dur)),
                updatedAt: raw.updatedAt ?? new Date().toISOString(),
              },
            ];
          });
          setContinueRail(next);
        } else {
          setContinueRail([]);
          errors.push(`Continue Watching (${cwRes.status})`);
        }

        if (errors.length > 0) setRailsError(errors.join(" · "));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setRailsError((e as Error).message || "Rails failed");
        }
      } finally {
        setRailsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, railsEnabled]);

  const content = useMemo(() => {
    if (active.loading) {
      return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className={cx("h-44", ui.skeleton)}
            />
          ))}
        </div>
      );
    }

    if (active.error) {
      return (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
          <div className="text-sm font-medium">Couldn’t load</div>
          <div className="mt-1 text-sm text-muted-foreground">{active.error}</div>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => location.reload()}
              className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Reload
            </button>
            <Link
              href="/upload"
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Upload
            </Link>
          </div>
        </div>
      );
    }

    if (view === "videos") {
      const items = videoList.items;
      if (!q && items.length === 0) {
        return (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">No published videos yet</div>
            <div className="mt-1 text-sm text-muted-foreground">
              Uploads are unlisted by default and won’t appear here until an admin
              publishes them. You’ll still get a watch link immediately after
              upload.
            </div>
            <div className="mt-5">
              <Link
                href="/upload"
                className="inline-flex items-center rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Upload an MP4
              </Link>
            </div>
          </div>
        );
      }
      if (q && items.length === 0) {
        return (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">No results</div>
            <div className="mt-1 text-sm text-muted-foreground">
              No published videos matched <span className="text-foreground">{q}</span>.
            </div>
          </div>
        );
      }
      return (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {items.map((v) => (
              <VideoCard
                key={v.videoId}
                video={v}
                href={`/watch/${encodeURIComponent(v.videoId)}`}
                showStatus={false}
                highlightQuery={q || undefined}
              />
            ))}
          </div>

          {active.hasMore ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={active.loadMore}
                disabled={active.loadingMore}
                className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
              >
                {active.loadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          ) : null}
        </div>
      );
    }

    const items = groupList.items;
    if (items.length === 0) {
      return (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">
            {q ? "No group results" : "No groups yet"}
          </div>
          <div className="mt-1 text-sm text-muted-foreground">
            {q
              ? "Try a different keyword."
              : "Groups will appear here once the API is available and groups have published videos."}
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {items.map((g) => (
            <GroupCard
              key={g.groupId}
              group={g}
              href={`/playlists/${encodeURIComponent(g.groupId)}`}
              highlightQuery={q || undefined}
            />
          ))}
        </div>

        {active.hasMore ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={active.loadMore}
              disabled={active.loadingMore}
              className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
            >
              {active.loadingMore ? "Loading…" : "Load more"}
            </button>
          </div>
        ) : null}
      </div>
    );
  }, [active, groupList.items, q, videoList.items, view]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{header}</h1>
            <div className="inline-flex rounded-xl border border-border bg-surface p-1 text-sm">
              {(["videos", "groups"] as const).map((mode) => {
                const isActive = view === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setUrlState({ q, view: mode, sort, duration, uploaded })}
                    className={
                      isActive
                        ? cx(
                            ui.button.base,
                            ui.button.secondary,
                            ui.button.sm,
                            "bg-background shadow-sm",
                          )
                        : cx(ui.button.base, ui.button.ghost, ui.button.sm)
                    }
                    aria-pressed={isActive}
                  >
                    {mode === "videos" ? "Videos" : "Groups"}
                  </button>
                );
              })}
            </div>

            {view === "videos" ? (
              <VideoSortToggle
                sort={sort}
                onChange={(nextSort) =>
                  setUrlState({ q, view, sort: nextSort, duration, uploaded })
                }
              />
            ) : null}

            {view === "videos" ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="sr-only">Duration</span>
                  <select
                    value={duration}
                    onChange={(e) =>
                      setUrlState({
                        q,
                        view,
                        sort,
                        duration: parseDurationFilter(e.target.value),
                        uploaded,
                      })
                    }
                    className={cx(ui.control.base, "h-9 py-2 text-sm")}
                    aria-label="Duration filter"
                  >
                    <option value="">Any duration</option>
                    <option value="short">Short</option>
                    <option value="medium">Medium</option>
                    <option value="long">Long</option>
                  </select>
                </label>

                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="sr-only">Upload time</span>
                  <select
                    value={uploaded}
                    onChange={(e) =>
                      setUrlState({
                        q,
                        view,
                        sort,
                        duration,
                        uploaded: parseUploadedFilter(e.target.value),
                      })
                    }
                    className={cx(ui.control.base, "h-9 py-2 text-sm")}
                    aria-label="Upload time filter"
                  >
                    <option value="">Any time</option>
                    <option value="today">Today</option>
                    <option value="week">This week</option>
                    <option value="month">This month</option>
                    <option value="year">This year</option>
                  </select>
                </label>

                {duration || uploaded ? (
                  <button
                    type="button"
                    onClick={() => setUrlState({ q, view, sort, duration: "", uploaded: "" })}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Clear filters
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">{helper}</p>
        </div>

        {view === "videos" && q && videoItems.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                playAllPendingRef.current = true;
                if (
                  videoItems.length < PLAY_ALL_LIMIT &&
                  videoHasMore &&
                  !videoLoadingMore &&
                  !playAllLoadMoreIssuedRef.current
                ) {
                  playAllLoadMoreIssuedRef.current = true;
                  videoLoadMore();
                  return;
                }
                executePlayAll();
              }}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Play all results
            </button>
            <Link
              href="/queue"
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Open queue
            </Link>
          </div>
        ) : null}
      </div>

      {railsEnabled && (railsLoading || railsError || (continueRail && continueRail.length > 0) || (watchLaterRail && watchLaterRail.length > 0)) ? (
        <div className="space-y-6">
          {railsError ? (
            <div className={cx(ui.banner.base, ui.banner.error)}>
              <div className="font-medium">Personal rails unavailable</div>
              <div className="mt-1 text-muted-foreground">{railsError}</div>
            </div>
          ) : null}

          {railsLoading && !continueRail && !watchLaterRail ? (
            <div className="grid gap-4 md:grid-cols-2">
              <div className={cx("h-40", ui.skeleton)} />
              <div className={cx("h-40", ui.skeleton)} />
            </div>
          ) : null}

          {continueRail && continueRail.length > 0 ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Continue watching</h2>
                <Link
                  href="/library?tab=continue"
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  View all
                </Link>
              </div>
              <div className="flex gap-4 overflow-x-auto pb-2">
                {continueRail.map((item) => (
                  <div key={item.videoId} className="w-72 shrink-0 space-y-2">
                    <VideoCard
                      video={item}
                      href={`/watch/${item.videoId}`}
                      progress={{
                        positionSeconds: item.positionSeconds,
                        durationSeconds: item.durationSeconds,
                      }}
                    />
                    <div className="space-y-1 text-xs text-muted-foreground">
                      <div className="flex items-center justify-between gap-2">
                        <span>Resume at {formatSeconds(item.positionSeconds)}</span>
                        <span>{new Date(item.updatedAt).toLocaleDateString()}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full bg-accent"
                          style={{
                            width: `${Math.max(
                              0,
                              Math.min(
                                100,
                                Math.round((item.positionSeconds / item.durationSeconds) * 100),
                              ),
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {watchLaterRail && watchLaterRail.length > 0 ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Watch later</h2>
                <Link
                  href="/library?tab=later"
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  View all
                </Link>
              </div>
              <div className="flex gap-4 overflow-x-auto pb-2">
                {watchLaterRail.map((item) => (
                  <div key={item.videoId} className="w-72 shrink-0">
                    <VideoCard video={item} href={`/watch/${item.videoId}`} />
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {!q && (featuredLoading || (featured && (featured.videos.length > 0 || featured.groups.length > 0))) ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Featured</h2>
            <span className="text-xs text-muted-foreground">Curated picks</span>
          </div>

          {featuredLoading && !featured ? (
            <div className="grid gap-4 md:grid-cols-2">
              <div className={cx("h-40", ui.skeleton)} />
              <div className={cx("h-40", ui.skeleton)} />
            </div>
          ) : null}

          {featured?.videos && featured.videos.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-medium text-muted-foreground">Videos</div>
              <div className="flex gap-4 overflow-x-auto pb-2">
                {featured.videos.map((item) => (
                  <div key={item.videoId} className="w-72 shrink-0">
                    <VideoCard
                      video={item}
                      href={`/watch/${encodeURIComponent(item.videoId)}`}
                      showStatus={false}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {featured?.groups && featured.groups.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-medium text-muted-foreground">Groups</div>
              <div className="flex gap-4 overflow-x-auto pb-2">
                {featured.groups.map((g) => (
                  <div key={g.groupId} className="w-72 shrink-0">
                    <GroupCard
                      group={g}
                      href={`/playlists/${encodeURIComponent(g.groupId)}`}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {subscriptionsEnabled &&
      (subscriptionsList.loading || subscriptionsList.error || subscriptionsList.items.length > 0) ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Subscriptions</h2>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/subscriptions"
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                See all
              </Link>
              <Link
                href="/creators"
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Find creators
              </Link>
            </div>
          </div>

          {subscriptionsList.loading ? (
            <div className="flex gap-4 overflow-x-auto pb-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className={cx("h-40 w-72 shrink-0", ui.skeleton)} />
              ))}
            </div>
          ) : subscriptionsList.error ? (
            <div className={cx(ui.banner.base, ui.banner.error)}>
              <div className="font-medium">Subscriptions unavailable</div>
              <div className="mt-1 text-muted-foreground">{subscriptionsList.error}</div>
            </div>
          ) : subscriptionsList.items.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-5 text-sm text-muted-foreground">
              Follow creators to see their new videos here.
            </div>
          ) : (
            <div className="flex gap-4 overflow-x-auto pb-2">
              {subscriptionsList.items.map((item) => (
                <div key={item.videoId} className="w-72 shrink-0">
                  <VideoCard
                    video={item}
                    href={`/watch/${encodeURIComponent(item.videoId)}`}
                    showStatus={false}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {newReleasesEnabled &&
      (newReleasesList.loading || newReleasesList.error || newReleasesList.items.length > 0) ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">New releases</h2>
            <Link
              href="/new-releases"
              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
            >
              See all
            </Link>
          </div>

          {newReleasesList.loading ? (
            <div className="flex gap-4 overflow-x-auto pb-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className={cx("h-40 w-72 shrink-0", ui.skeleton)} />
              ))}
            </div>
          ) : newReleasesList.error ? (
            <div className={cx(ui.banner.base, ui.banner.error)}>
              <div className="font-medium">New releases unavailable</div>
              <div className="mt-1 text-muted-foreground">{newReleasesList.error}</div>
            </div>
          ) : (
            <div className="flex gap-4 overflow-x-auto pb-2">
              {newReleasesList.items.map((item) => (
                <div key={item.videoId} className="w-72 shrink-0">
                  <VideoCard
                    video={item}
                    href={`/watch/${encodeURIComponent(item.videoId)}`}
                    showStatus={false}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {trendingEnabled ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Trending</h2>
            <Link
              href={`/${buildQueryString({ sort: "views" })}`}
              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
            >
              See all
            </Link>
          </div>

          {trendingList.loading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className={cx("h-44", ui.skeleton)} />
              ))}
            </div>
          ) : trendingList.error ? (
            <div className={cx(ui.banner.base, ui.banner.error)}>
              <div className="font-medium">Trending unavailable</div>
              <div className="mt-1 text-muted-foreground">{trendingList.error}</div>
            </div>
          ) : trendingList.items.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-6">
              <div className="text-sm font-medium">No trending videos yet</div>
              <div className="mt-1 text-sm text-muted-foreground">
                Trending is based on view counts. Play a few published videos to seed it.
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {trendingList.items.map((v) => (
                <VideoCard
                  key={v.videoId}
                  video={v}
                  href={`/watch/${encodeURIComponent(v.videoId)}`}
                  showStatus={false}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {content}
      <div ref={sentinelRef} className="h-px" aria-hidden="true" />
    </div>
  );
}
