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
import { clearWatchHistory, removeWatchHistory, useWatchHistory } from "@/lib/history";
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
const QUICK_HISTORY_LIMIT = 10;
const SUBSCRIPTIONS_SEEN_KEY = "vedio.subscriptionsShelfSeen.v1";
const SUBSCRIPTIONS_SEEN_EVENT = "vedio:subscriptions-shelf-seen-changed";
const SUBSCRIPTIONS_SEEN_VERSION = 1 as const;
const SUBSCRIPTIONS_SEEN_MAX = 500;

type SubscriptionsSeenStateV1 = {
  version: typeof SUBSCRIPTIONS_SEEN_VERSION;
  ids: string[];
};

function safeParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function readSubscriptionsSeenIds(): string[] {
  if (typeof window === "undefined") return [];
  const raw = window.localStorage.getItem(SUBSCRIPTIONS_SEEN_KEY);
  if (!raw) return [];
  const parsed = safeParseJson(raw);
  if (!parsed || typeof parsed !== "object") return [];
  const obj = parsed as Partial<SubscriptionsSeenStateV1> & Record<string, unknown>;
  if (obj.version !== SUBSCRIPTIONS_SEEN_VERSION) return [];
  const idsRaw = Array.isArray(obj.ids) ? obj.ids : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const it of idsRaw) {
    if (typeof it !== "string") continue;
    const id = it.trim();
    if (!id) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= SUBSCRIPTIONS_SEEN_MAX) break;
  }
  return out;
}

function writeSubscriptionsSeenIds(ids: string[]): void {
  if (typeof window === "undefined") return;
  const next: SubscriptionsSeenStateV1 = { version: SUBSCRIPTIONS_SEEN_VERSION, ids };
  try {
    window.localStorage.setItem(SUBSCRIPTIONS_SEEN_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new Event(SUBSCRIPTIONS_SEEN_EVENT));
  } catch {
    // ignore
  }
}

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

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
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
  const unwatched = (searchParams.get("unwatched") ?? "") === "1";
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

  const [subscriptionsSeenIds, setSubscriptionsSeenIds] = useState<string[]>([]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const refresh = () => queueMicrotask(() => setSubscriptionsSeenIds(readSubscriptionsSeenIds()));
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SUBSCRIPTIONS_SEEN_KEY) return;
      refresh();
    };
    window.addEventListener(SUBSCRIPTIONS_SEEN_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SUBSCRIPTIONS_SEEN_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const subscriptionsSeenSet = useMemo(
    () => new Set(subscriptionsSeenIds),
    [subscriptionsSeenIds],
  );

  const quickHistory = useWatchHistory();
  const quickHistoryItems = useMemo(
    () => quickHistory.slice(0, QUICK_HISTORY_LIMIT),
    [quickHistory],
  );
  const [quickHistoryDetailsById, setQuickHistoryDetailsById] = useState<
    Record<string, VideoListItem>
  >({});

  const onRemoveQuickHistory = useCallback((videoId: string) => {
    removeWatchHistory(videoId);
    setQuickHistoryDetailsById((prev) => {
      if (!prev[videoId]) return prev;
      const next = { ...prev };
      delete next[videoId];
      return next;
    });
  }, []);

  const onClearQuickHistory = useCallback(() => {
    if (typeof window !== "undefined") {
      const ok = window.confirm("Clear local watch history on this device?");
      if (!ok) return;
    }
    clearWatchHistory();
    setQuickHistoryDetailsById({});
  }, []);

  useEffect(() => {
    if (quickHistoryItems.length === 0) return;

    const missing = quickHistoryItems
      .map((it) => it.videoId)
      .filter((id) => !quickHistoryDetailsById[id])
      .slice(0, QUICK_HISTORY_LIMIT);
    if (missing.length === 0) return;

    const ac = new AbortController();
    (async () => {
      const queue = [...missing];
      const workers = Array.from({ length: Math.min(3, queue.length) }).map(async () => {
        while (queue.length > 0) {
          const nextId = queue.shift();
          if (!nextId) return;
          try {
            const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(nextId)}`), {
              signal: ac.signal,
              headers: { accept: "application/json" },
            });
            if (!res.ok) continue;
            const data = (await res.json()) as unknown;
            if (!data || typeof data !== "object") continue;
            const raw = data as Record<string, unknown>;
            if (typeof raw.videoId !== "string") continue;
            setQuickHistoryDetailsById((prev) => ({
              ...prev,
              [raw.videoId as string]: {
                videoId: raw.videoId as string,
                title: typeof raw.title === "string" ? raw.title : "Untitled",
                description: typeof raw.description === "string" ? raw.description : "",
                status: typeof raw.status === "string" ? raw.status : "unknown",
                createdAt: typeof raw.createdAt === "string" ? raw.createdAt : null,
                publishedAt: typeof raw.publishedAt === "string" ? raw.publishedAt : null,
                thumbnailUrl: typeof raw.thumbnailUrl === "string" ? raw.thumbnailUrl : null,
                creatorUserId: typeof raw.creatorUserId === "string" ? raw.creatorUserId : null,
                creatorDisplayName:
                  typeof raw.creatorDisplayName === "string" ? raw.creatorDisplayName : null,
                creatorAvatarUrl:
                  typeof raw.creatorAvatarUrl === "string" ? raw.creatorAvatarUrl : null,
              },
            }));
          } catch (e) {
            if ((e as Error).name === "AbortError") return;
          }
        }
      });

      await Promise.all(workers);
    })();

    return () => ac.abort();
  }, [quickHistoryDetailsById, quickHistoryItems]);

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
      unwatched: boolean;
    }) => {
      router.push(
        `/${buildQueryString({
          q: next.q.trim() ? next.q.trim() : null,
          view: next.view !== "videos" ? next.view : null,
          sort: next.view === "videos" ? sortToParam(next.sort) : null,
          duration: next.view === "videos" && next.duration ? next.duration : null,
          uploaded: next.view === "videos" && next.uploaded ? next.uploaded : null,
          unwatched: next.view === "videos" && next.unwatched ? "1" : null,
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
    if (unwatched && authHeader) params.set("unwatched", "1");
    return params.toString();
  }, [authHeader, duration, q, sort, uploaded, unwatched]);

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
    key: `videos:${q}:${sort}:${duration}:${uploaded}:${unwatched ? "unwatched" : "all"}:${Boolean(authHeader)}`,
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

  const subscriptionsUnreadCount = useMemo(() => {
    if (!subscriptionsEnabled) return 0;
    const ids = subscriptionsList.items.map((it) => it.videoId);
    return ids.filter((id) => id && !subscriptionsSeenSet.has(id)).length;
  }, [subscriptionsEnabled, subscriptionsList.items, subscriptionsSeenSet]);

  const markSubscriptionsSeen = useCallback((videoId: string) => {
    const id = (videoId ?? "").trim();
    if (!id) return;
    if (subscriptionsSeenSet.has(id)) return;

    setSubscriptionsSeenIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [id, ...prev].slice(0, SUBSCRIPTIONS_SEEN_MAX);
      queueMicrotask(() => writeSubscriptionsSeenIds(next));
      return next;
    });
  }, [subscriptionsSeenSet]);

  const markAllSubscriptionsSeen = useCallback(() => {
    const ids = subscriptionsList.items.map((it) => it.videoId).filter(Boolean);
    if (ids.length === 0) return;

    setSubscriptionsSeenIds((prev) => {
      const seen = new Set(prev);
      let changed = false;
      const next = [...prev];
      for (const id of ids) {
        if (!id || seen.has(id)) continue;
        seen.add(id);
        next.unshift(id);
        changed = true;
      }
      if (!changed) return prev;
      const trimmed = next.slice(0, SUBSCRIPTIONS_SEEN_MAX);
      queueMicrotask(() => writeSubscriptionsSeenIds(trimmed));
      return trimmed;
    });
  }, [subscriptionsList.items]);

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
      const base = q
        ? "Published videos only. Shareable URL via q + view."
        : "Published videos only. Uploads are unlisted until an admin publishes them.";
      if (unwatched && !authHeader) return `${base} Log in to filter unwatched.`;
      return base;
    }
    return "Groups are curated collections of published videos.";
  }, [authHeader, q, unwatched, view]);

  const playAllPendingRef = useRef(false);
  const playAllRunRef = useRef(false);
  const playAllLoadMoreIssuedRef = useRef(false);

  useEffect(() => {
    playAllPendingRef.current = false;
    playAllRunRef.current = false;
    playAllLoadMoreIssuedRef.current = false;
  }, [duration, q, sort, uploaded, unwatched, view]);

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
	          duration: view === "videos" && duration ? duration : null,
	          uploaded: view === "videos" && uploaded ? uploaded : null,
	          unwatched: view === "videos" && unwatched ? "1" : null,
	        })}`,
	      );
	    }
	    router.push(`/watch/${encodeURIComponent(candidates[0].videoId)}`);
	  }, [duration, playRequested, q, router, sort, toast, uploaded, unwatched, videoItems, view]);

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
	            <div className="text-sm font-medium">
	              {unwatched && authHeader ? "No unwatched videos" : "No published videos yet"}
	            </div>
	            <div className="mt-1 text-sm text-muted-foreground">
	              {unwatched && authHeader
	                ? "Everything here is currently marked as watched."
	                : "Uploads are unlisted by default and won’t appear here until an admin publishes them. You’ll still get a watch link immediately after upload."}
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
	            <div className="text-sm font-medium">
	              {unwatched && authHeader ? "No unwatched results" : "No results"}
	            </div>
	            <div className="mt-1 text-sm text-muted-foreground">
	              {unwatched && authHeader ? (
	                <>
	                  No unwatched videos matched <span className="text-foreground">{q}</span>.
	                </>
	              ) : (
	                <>
	                  No published videos matched <span className="text-foreground">{q}</span>.
	                </>
	              )}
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
  }, [active, authHeader, groupList.items, q, unwatched, videoList.items, view]);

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
	                    onClick={() => setUrlState({ q, view: mode, sort, duration, uploaded, unwatched })}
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
	                  setUrlState({ q, view, sort: nextSort, duration, uploaded, unwatched })
	                }
	              />
	            ) : null}

	            {view === "videos" ? (
	              <div className="flex flex-wrap items-center gap-2">
	                <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
	                  <input
	                    type="checkbox"
	                    checked={unwatched}
	                    onChange={(e) => {
	                      if (e.target.checked && !authHeader) {
	                        router.push(
	                          loginHref(
	                            `/${buildQueryString({
	                              q: q.trim() ? q.trim() : null,
	                              view: view !== "videos" ? view : null,
	                              sort: view === "videos" ? sortToParam(sort) : null,
	                              duration: view === "videos" && duration ? duration : null,
	                              uploaded: view === "videos" && uploaded ? uploaded : null,
	                              unwatched: "1",
	                            })}`,
	                          ),
	                        );
	                        return;
	                      }
	                      setUrlState({ q, view, sort, duration, uploaded, unwatched: e.target.checked });
	                    }}
	                    className={ui.control.checkbox}
	                  />
	                  Unwatched only
	                </label>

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
	                        unwatched,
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
	                        unwatched,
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

	                {duration || uploaded || unwatched ? (
	                  <button
	                    type="button"
	                    onClick={() => setUrlState({ q, view, sort, duration: "", uploaded: "", unwatched: false })}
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

      {!q && view === "videos" && quickHistoryItems.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">History (this device)</h2>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/library?tab=history"
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                View all
              </Link>
              <button
                type="button"
                onClick={onClearQuickHistory}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Clear local history
              </button>
            </div>
          </div>

          <div className="flex gap-4 overflow-x-auto pb-2">
            {quickHistoryItems.map((it) => {
              const details = quickHistoryDetailsById[it.videoId];
              const href = `/watch/${encodeURIComponent(it.videoId)}`;
              return (
                <div key={it.videoId} className="w-72 shrink-0 space-y-2">
                  {details ? (
                    <VideoCard video={details} href={href} showStatus={false} />
                  ) : (
                    <Link
                      href={href}
                      className={cx(
                        "block h-40 rounded-2xl border border-border bg-surface transition hover:bg-surface-2",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      )}
                      aria-label="Watch video"
                    >
                      <div className={cx("h-full", ui.skeleton)} />
                    </Link>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs text-muted-foreground">
                      Watched {new Date(it.watchedAt).toLocaleDateString()}
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveQuickHistory(it.videoId)}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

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
	                  href="/continue-watching"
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
	                  href="/watch-later"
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
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold">Subscriptions</h2>
              {subscriptionsUnreadCount > 0 ? (
                <span className="rounded-full border border-border bg-surface px-2 py-1 text-xs font-medium text-foreground">
                  {subscriptionsUnreadCount} new
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={markAllSubscriptionsSeen}
                disabled={subscriptionsList.items.length === 0 || subscriptionsUnreadCount === 0}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Mark all seen
              </button>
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
              {subscriptionsList.items.map((item) => {
                const unseen = !subscriptionsSeenSet.has(item.videoId);
                return (
                <div
                  key={item.videoId}
                  className="relative w-72 shrink-0"
                  onClickCapture={() => markSubscriptionsSeen(item.videoId)}
                >
                  {unseen ? (
                    <div className="pointer-events-none absolute left-3 top-3 z-30 size-2 rounded-full bg-accent" />
                  ) : null}
                  <VideoCard
                    video={item}
                    href={`/watch/${encodeURIComponent(item.videoId)}`}
                    showStatus={false}
                  />
                </div>
              )})}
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
