"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import UserAvatar from "@/app/_components/UserAvatar";
import VideoCover from "@/app/_components/VideoCover";
import VideoPlayer from "@/app/_components/VideoPlayer";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem } from "@/lib/groupModels";
import { useHybridList } from "@/lib/hybridList";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";
import {
  addToQueue,
  clearQueue,
  encodeQueueIds,
  moveQueueItem,
  playNext,
  removeFromQueue,
  type QueueItem,
  useQueue,
  useQueueRepeatAll,
} from "@/lib/queue";
import { formatViewCount, shortId } from "@/lib/p5Discoverability";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type Video = {
  videoId: string;
  title: string;
  description: string;
  status: string;
  publishedAt?: string | null;
  createdAt?: string | null;
  creatorUserId?: string | null;
  creatorDisplayName?: string | null;
  creatorAvatarUrl?: string | null;
  viewCount?: number | null;
  tags?: string[] | null;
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
type ContinueWatchingResponse = { items?: WatchProgressResponse[] };

type AutoplayState = "idle" | "playing" | "muted" | "blocked";

const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const PLAYBACK_RATE_STORAGE_KEY = "vedio.playbackRate";
const VIEWER_ID_STORAGE_KEY = "vedio.viewerId";

const MAX_SHARE_ITEMS = 50;
const MAX_SHARE_URL_LENGTH = 1800;

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function getOrCreateViewerId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const existing = (localStorage.getItem(VIEWER_ID_STORAGE_KEY) ?? "").trim();
    if (existing) return existing;

    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    localStorage.setItem(VIEWER_ID_STORAGE_KEY, id);
    return id;
  } catch {
    return null;
  }
}

type VideoGroupsResponse = { items?: Array<{ groupId?: string; name?: string }> };

function extractVideoGroupMap(data: unknown): {
  ids: string[];
  namesById: Record<string, string>;
} {
  if (!data || typeof data !== "object") return { ids: [], namesById: {} };
  const raw = data as VideoGroupsResponse;
  const items = Array.isArray(raw.items) ? raw.items : [];

  const ids: string[] = [];
  const namesById: Record<string, string> = {};
  for (const it of items) {
    const groupId = typeof it?.groupId === "string" ? it.groupId : null;
    const name = typeof it?.name === "string" ? it.name : null;
    if (!groupId) continue;
    ids.push(groupId);
    if (name) namesById[groupId] = name;
  }

  return { ids, namesById };
}

function safeVideoItems(data: unknown): VideoListItem[] {
  return extractVideoItems(data).map((v) => ({
    videoId: v.videoId,
    title: typeof v.title === "string" && v.title.trim() ? v.title : v.videoId,
    description: typeof v.description === "string" ? v.description : "",
    status: typeof v.status === "string" ? v.status : "",
    publishedAt: v.publishedAt ?? null,
    createdAt: v.createdAt ?? null,
    thumbnailUrl: v.thumbnailUrl ?? null,
    creatorUserId:
      typeof (v as { creatorUserId?: unknown }).creatorUserId === "string"
        ? ((v as { creatorUserId?: unknown }).creatorUserId as string)
        : null,
    creatorDisplayName:
      typeof (v as { creatorDisplayName?: unknown }).creatorDisplayName === "string"
        ? ((v as { creatorDisplayName?: unknown }).creatorDisplayName as string)
        : null,
    creatorAvatarUrl:
      typeof (v as { creatorAvatarUrl?: unknown }).creatorAvatarUrl === "string"
        ? ((v as { creatorAvatarUrl?: unknown }).creatorAvatarUrl as string)
        : null,
    viewCount: (() => {
      const raw = (v as { viewCount?: unknown }).viewCount;
      const n = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isFinite(n) || n < 0) return null;
      return Math.floor(n);
    })(),
    tags: (() => {
      const raw = (v as { tags?: unknown }).tags;
      if (!Array.isArray(raw)) return null;
      return raw
        .filter((it): it is string => typeof it === "string" && Boolean(it.trim()))
        .slice(0, 20);
    })(),
  }));
}

function MoreVideoRow({ video, href }: { video: VideoListItem; href?: string }) {
  return (
    <Link
      href={href ?? `/watch/${encodeURIComponent(video.videoId)}`}
      className="group flex gap-2 rounded-xl border border-border bg-surface p-2 transition hover:border-muted-foreground/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="w-28 shrink-0 overflow-hidden rounded-lg border border-border bg-surface-2 sm:w-32">
        <VideoCover thumbnailUrl={video.thumbnailUrl} />
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{video.title}</div>
        <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
          {video.description || "—"}
        </div>
      </div>
    </Link>
  );
}

function normalizeQueueTitle(item: QueueItem): string {
  const title = (item.title ?? "").trim();
  return title ? title : item.videoId;
}

export default function WatchClient({
  videoId,
  groupId,
}: {
  videoId: string;
  groupId?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const normalizedGroupId = useMemo(() => {
    const trimmed = (groupId ?? "").trim();
    return trimmed ? trimmed : null;
  }, [groupId]);

  const watchPath = useMemo(() => {
    const base = `/watch/${encodeURIComponent(videoId)}`;
    if (!normalizedGroupId) return base;
    return `${base}?groupId=${encodeURIComponent(normalizedGroupId)}`;
  }, [normalizedGroupId, videoId]);

  const startAtSeconds = useMemo(() => {
    const raw = (searchParams.get("t") ?? "").trim();
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.floor(n);
  }, [searchParams]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<Video | null>(null);
  const [playback, setPlayback] = useState<PlaybackUrlResponse | null>(null);
  const [playbackRefreshBusy, setPlaybackRefreshBusy] = useState(false);

  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const playbackRateHydratedRef = useRef(false);
  const refreshPlaybackInFlightRef = useRef<Promise<void> | null>(null);

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(
    () => (token ? bearerToken(token) : null),
    [token],
  );
  const [isAdmin, setIsAdmin] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [autoplay, setAutoplay] = useState<AutoplayState>("idle");
  const userPausedRef = useRef(false);
  const viewerIdRef = useRef<string | null>(null);
  const viewRecordedRef = useRef(false);

  const [resumeAt, setResumeAt] = useState<number | null>(null);
  const resumeAppliedRef = useRef(false);
  const lastProgressSentAtRef = useRef(0);
  const lastProgressSentPosRef = useRef(0);

  const [watchLater, setWatchLater] = useState<boolean | null>(null);
  const [watchLaterBusy, setWatchLaterBusy] = useState(false);

  const [myGroups, setMyGroups] = useState<GroupListItem[]>([]);
  const [myGroupsLoading, setMyGroupsLoading] = useState(false);
  const [myGroupsError, setMyGroupsError] = useState<string | null>(null);

  const [videoGroupIds, setVideoGroupIds] = useState<string[]>([]);
  const [videoGroupNamesById, setVideoGroupNamesById] = useState<Record<string, string>>(
    {},
  );
  const [videoGroupsLoading, setVideoGroupsLoading] = useState(false);
  const [videoGroupsForbidden, setVideoGroupsForbidden] = useState(false);

  const [groupBusyById, setGroupBusyById] = useState<Record<string, boolean>>({});
  const [groupEditBlocked, setGroupEditBlocked] = useState(false);

  const [contextGroupName, setContextGroupName] = useState<string | null>(null);
  const [contextVideos, setContextVideos] = useState<VideoListItem[]>([]);
  const [contextLoading, setContextLoading] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);

  const [autoplayNextEnabled, setAutoplayNextEnabled] = useState(true);
  const [upNextVisible, setUpNextVisible] = useState(false);
  const [upNextCountdownSeconds, setUpNextCountdownSeconds] = useState<number | null>(
    null,
  );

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

  const moreNextVideo = useMemo(() => moreVideoItems[0] ?? null, [moreVideoItems]);

  const queue = useQueue();
  const queueItems = queue.items;
  const repeatAll = useQueueRepeatAll();

  const queueIndex = useMemo(
    () => queueItems.findIndex((it) => it.videoId === videoId),
    [queueItems, videoId],
  );

  const queueNextItem = useMemo(() => {
    if (queueIndex < 0) return null;

    const next = queueItems[queueIndex + 1] ?? null;
    if (next) return next;
    if (!repeatAll) return null;
    return queueItems[0] ?? null;
  }, [queueIndex, queueItems, repeatAll]);

  const queueNextVideo = useMemo<VideoListItem | null>(() => {
    if (!queueNextItem) return null;
    return {
      videoId: queueNextItem.videoId,
      title: normalizeQueueTitle(queueNextItem),
      description: "",
      status: "published",
      publishedAt: null,
      createdAt: null,
      thumbnailUrl: queueNextItem.thumbnailUrl ?? null,
    };
  }, [queueNextItem]);

  const contextItems = useMemo(() => {
    if (!normalizedGroupId) return [];
    if (contextVideos.length === 0) return [];
    const idx = contextVideos.findIndex((v) => v.videoId === videoId);
    if (idx < 0) return [];
    return contextVideos.slice(idx + 1).filter((v) => v.videoId !== videoId).slice(0, 10);
  }, [contextVideos, normalizedGroupId, videoId]);

  const contextNextVideo = useMemo(() => contextItems[0] ?? null, [contextItems]);

  const nextVideo = useMemo(
    () => queueNextVideo ?? contextNextVideo ?? moreNextVideo,
    [contextNextVideo, moreNextVideo, queueNextVideo],
  );

  const showMoreRail = useMemo(
    () => !moreVideos.error && (moreVideos.loading || moreVideoItems.length > 0),
    [moreVideoItems.length, moreVideos.error, moreVideos.loading],
  );

  const showQueueRail = queueItems.length > 0;
  const queueDetailsRef = useRef<HTMLDetailsElement | null>(null);

  useEffect(() => {
    const el = queueDetailsRef.current;
    if (!el) return;
    if (typeof window === "undefined" || !window.matchMedia) return;

    const mql = window.matchMedia("(min-width: 1024px)");
    const apply = () => {
      if (mql.matches) el.open = true;
    };

    apply();

    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", apply);
      return () => mql.removeEventListener("change", apply);
    }

    mql.addListener(apply);
    return () => mql.removeListener(apply);
  }, []);

  const groupNameById = useMemo(() => {
    const next: Record<string, string> = { ...videoGroupNamesById };
    for (const g of myGroups) {
      next[g.groupId] = g.name;
    }
    return next;
  }, [myGroups, videoGroupNamesById]);

  const selectedGroupIds = useMemo(() => new Set(videoGroupIds), [videoGroupIds]);

  const groupBadges = useMemo(
    () =>
      videoGroupIds.map((groupId) => ({
        groupId,
        name: groupNameById[groupId] ?? groupId,
      })),
    [groupNameById, videoGroupIds],
  );

  const canEditGroups = useMemo(
    () => Boolean(authHeader && !videoGroupsForbidden && !groupEditBlocked),
    [authHeader, groupEditBlocked, videoGroupsForbidden],
  );

  const nextVideoPath = useMemo(() => {
    if (!nextVideo) return null;
    const base = `/watch/${encodeURIComponent(nextVideo.videoId)}`;
    if (queueNextItem && nextVideo.videoId === queueNextItem.videoId) return base;
    if (!normalizedGroupId || !contextNextVideo) return base;
    if (nextVideo.videoId !== contextNextVideo.videoId) return base;
    return `${base}?groupId=${encodeURIComponent(normalizedGroupId)}`;
  }, [contextNextVideo, nextVideo, normalizedGroupId, queueNextItem]);

  useEffect(() => {
    setUpNextVisible(false);
    setUpNextCountdownSeconds(null);
  }, [videoId]);

  useEffect(() => {
    viewRecordedRef.current = false;
  }, [videoId]);

  useEffect(() => {
    const stored = getStoredAuthToken();
    if (!stored) return;
    setToken(stored);
  }, []);

  useEffect(() => {
    viewerIdRef.current = getOrCreateViewerId();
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
    setMyGroups([]);
    setMyGroupsError(null);
    setMyGroupsLoading(false);

    if (!authHeader) return;

    const ac = new AbortController();
    (async () => {
      try {
        setMyGroupsLoading(true);
        const res = await fetch(apiPath("/v1/me/groups?limit=100"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          return;
        }

        if (!res.ok) {
          setMyGroupsError(`Groups failed: ${res.status}`);
          return;
        }

        const data = (await res.json()) as unknown;
        setMyGroups(extractGroupItems(data));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setMyGroupsError((e as Error).message || "Failed to load groups");
        }
      } finally {
        setMyGroupsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader]);

  useEffect(() => {
    setVideoGroupIds([]);
    setVideoGroupNamesById({});
    setVideoGroupsForbidden(false);
    setVideoGroupsLoading(false);
    setGroupEditBlocked(false);
    setGroupBusyById({});

    if (!authHeader) return;

    const ac = new AbortController();
    (async () => {
      try {
        setVideoGroupsLoading(true);
        const res = await fetch(
          apiPath(`/v1/me/videos/${encodeURIComponent(videoId)}/groups`),
          {
            signal: ac.signal,
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );

        if (res.status === 401) {
          clearStoredAuthToken();
          setToken(null);
          return;
        }

        if (res.status === 403) {
          setVideoGroupsForbidden(true);
          return;
        }

        if (!res.ok) return;
        const data = (await res.json()) as unknown;
        const extracted = extractVideoGroupMap(data);
        setVideoGroupIds(extracted.ids);
        setVideoGroupNamesById(extracted.namesById);
      } catch {
        // ignore
      } finally {
        setVideoGroupsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, videoId]);

  useEffect(() => {
    setContextError(null);
    setContextGroupName(null);
    setContextVideos([]);
    setContextLoading(false);

    if (!normalizedGroupId) return;

    const ac = new AbortController();
    (async () => {
      setContextLoading(true);
      try {
        let res: Response | null = null;

        if (authHeader) {
          const ownerRes = await fetch(
            apiPath(`/v1/me/groups/${encodeURIComponent(normalizedGroupId)}/videos?limit=100`),
            {
              signal: ac.signal,
              headers: { accept: "application/json", Authorization: authHeader },
            },
          );

          if (ownerRes.status === 401) {
            clearStoredAuthToken();
            setToken(null);
          } else if (ownerRes.ok) {
            res = ownerRes;
          }
        }

        if (!res) {
          res = await fetch(
            apiPath(`/v1/groups/${encodeURIComponent(normalizedGroupId)}?limit=100`),
            {
              signal: ac.signal,
              headers: { accept: "application/json" },
            },
          );
        }

        if (!res.ok) throw new Error(`Group context failed: ${res.status}`);

        const data = (await res.json()) as unknown;
        if (data && typeof data === "object") {
          const raw = data as Record<string, unknown>;
          const name =
            typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null;
          setContextGroupName(name);
        }
        setContextVideos(safeVideoItems(data));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setContextError((e as Error).message || "Failed to load group context");
        }
      } finally {
        setContextLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, normalizedGroupId]);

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
    if (refreshPlaybackInFlightRef.current) return refreshPlaybackInFlightRef.current;

    const p = (async () => {
      setPlaybackRefreshBusy(true);
      const res = await fetch(
        apiPath(`/v1/videos/${encodeURIComponent(videoId)}/playback-url`),
        {
          headers: { accept: "application/json" },
        },
      );
      if (!res.ok) throw new Error(`Playback URL failed: ${res.status}`);
      const data = (await res.json()) as PlaybackUrlResponse;
      setPlayback(data);
    })();

    refreshPlaybackInFlightRef.current = p.finally(() => {
      refreshPlaybackInFlightRef.current = null;
      setPlaybackRefreshBusy(false);
    });

    return refreshPlaybackInFlightRef.current;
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
        apiPath(`/v1/me/continue-watching?limit=200`),
        {
          headers: { accept: "application/json", Authorization: authHeader },
        },
      );
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as ContinueWatchingResponse;
      const items = Array.isArray(data.items) ? data.items : [];
      const match = items.find((it) => it?.videoId === videoId) ?? null;
      const positionSeconds = match?.positionSeconds;
      if (typeof positionSeconds === "number" && Number.isFinite(positionSeconds) && positionSeconds > 0) {
        setResumeAt(positionSeconds);
        return;
      }
      setResumeAt(null);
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

    if (resumeAppliedRef.current) return;

    if (startAtSeconds !== null) {
      const safe = Math.max(0, Math.min(startAtSeconds, Math.max(0, el.duration - 2)));
      if (Number.isFinite(safe) && safe > 0) {
        el.currentTime = safe;
        toast({ variant: "info", title: `Starting at ${formatSeconds(safe)}.` });
      }
      resumeAppliedRef.current = true;
      return;
    }

    if (resumeAt && resumeAt > 0) {
      const safe = Math.max(0, Math.min(resumeAt, Math.max(0, el.duration - 2)));
      if (Number.isFinite(safe) && safe > 0) {
        el.currentTime = safe;
        toast({ variant: "info", title: `Resumed at ${formatSeconds(safe)}.` });
      }
      resumeAppliedRef.current = true;
    }
  }, [resumeAt, startAtSeconds, toast]);

  const recordView = useCallback(async () => {
    if (viewRecordedRef.current) return;
    viewRecordedRef.current = true;

    const viewerId = viewerIdRef.current ?? getOrCreateViewerId();
    viewerIdRef.current = viewerId;

    const headers: Record<string, string> = { accept: "application/json" };
    if (viewerId) headers["x-viewer-id"] = viewerId;
    if (authHeader) headers.Authorization = authHeader;

    try {
      const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/views`), {
        method: "POST",
        headers,
      });
      if (!res.ok) return;

      const data = (await res.json().catch(() => null)) as unknown;
      if (!data || typeof data !== "object") return;
      const raw = data as Record<string, unknown>;

      const next = typeof raw.viewCount === "number" ? raw.viewCount : Number(raw.viewCount);
      if (!Number.isFinite(next) || next < 0) return;
      setVideo((prev) => (prev ? { ...prev, viewCount: Math.floor(next) } : prev));
    } catch {
      // ignore
    }
  }, [authHeader, videoId]);

  const onPlay = useCallback(() => {
    setAutoplay((prev) => (prev === "idle" ? "playing" : prev));
    setUpNextVisible(false);
    setUpNextCountdownSeconds(null);
    recordView().catch(() => {
      // ignore
    });
  }, [recordView]);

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
    if (!nextVideo) return;
    setUpNextVisible(true);
    setUpNextCountdownSeconds(autoplayNextEnabled ? 5 : null);
  }, [autoplayNextEnabled, nextVideo, sendProgress]);

  useEffect(() => {
    if (!upNextVisible) return;
    if (!nextVideo) return;
    if (!autoplayNextEnabled) return;
    if (upNextCountdownSeconds === null) return;
    if (upNextCountdownSeconds <= 0) return;

    const t = window.setTimeout(() => {
      setUpNextCountdownSeconds((prev) =>
        prev === null ? prev : Math.max(0, prev - 1),
      );
    }, 1000);

    return () => window.clearTimeout(t);
  }, [autoplayNextEnabled, nextVideo, upNextCountdownSeconds, upNextVisible]);

  useEffect(() => {
    if (!upNextVisible) return;
    if (!nextVideo) return;
    if (!autoplayNextEnabled) return;
    if (upNextCountdownSeconds !== 0) return;
    if (!nextVideoPath) return;

    setUpNextVisible(false);
    setUpNextCountdownSeconds(null);

    if (nextVideo.videoId === videoId) {
      const el = videoRef.current;
      if (!el) return;
      el.currentTime = 0;
      userPausedRef.current = false;
      void attemptAutoplay();
      return;
    }

    router.push(nextVideoPath);
  }, [
    autoplayNextEnabled,
    nextVideo,
    nextVideoPath,
    attemptAutoplay,
    router,
    upNextCountdownSeconds,
    upNextVisible,
    videoId,
  ]);

  useEffect(() => {
    if (!upNextVisible) return;
    if (autoplayNextEnabled) return;
    if (upNextCountdownSeconds === null) return;
    setUpNextCountdownSeconds(null);
  }, [autoplayNextEnabled, upNextCountdownSeconds, upNextVisible]);

  const playNextNow = useCallback(() => {
    if (!nextVideo) return;
    if (!nextVideoPath) return;
    setUpNextVisible(false);
    setUpNextCountdownSeconds(null);

    if (nextVideo.videoId === videoId) {
      const el = videoRef.current;
      if (!el) return;
      el.currentTime = 0;
      userPausedRef.current = false;
      void attemptAutoplay();
      return;
    }

    router.push(nextVideoPath);
  }, [attemptAutoplay, nextVideo, nextVideoPath, router, videoId]);

  const cancelUpNext = useCallback(() => {
    setUpNextCountdownSeconds(null);
  }, []);

  const toggleGroupMembership = useCallback(
    async (groupId: string, checked: boolean) => {
      if (!authHeader) return;
      if (videoGroupsForbidden) return;
      if (groupEditBlocked) return;
      if (groupBusyById[groupId]) return;

      const prevIds = videoGroupIds;
      const nextIds = checked
        ? prevIds.includes(groupId)
          ? prevIds
          : [...prevIds, groupId]
        : prevIds.filter((id) => id !== groupId);

      setVideoGroupIds(nextIds);
      setGroupBusyById((prev) => ({ ...prev, [groupId]: true }));

      try {
        const res = await fetch(
          apiPath(
            `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(videoId)}`,
          ),
          {
            method: checked ? "PUT" : "DELETE",
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );

        if (res.status === 401) {
          clearStoredAuthToken();
          setToken(null);
          setVideoGroupIds(prevIds);
          return;
        }

        if (res.status === 403) {
          setGroupEditBlocked(true);
          setVideoGroupIds(prevIds);
          toast({
            variant: "error",
            title: "Group update blocked.",
            description: "You can only manage groups for videos you uploaded.",
          });
          return;
        }

        if (!res.ok) throw new Error(`Request failed: ${res.status}`);

        toast({
          variant: checked ? "success" : "info",
          title: checked ? "Added to group." : "Removed from group.",
        });
      } catch (e) {
        setVideoGroupIds(prevIds);
        toast({
          variant: "error",
          title: "Group update failed.",
          description: (e as Error).message || "Action failed",
        });
      } finally {
        setGroupBusyById((prev) => {
          const next = { ...prev };
          delete next[groupId];
          return next;
        });
      }
    },
    [
      authHeader,
      groupBusyById,
      groupEditBlocked,
      toast,
      videoGroupIds,
      videoGroupsForbidden,
      videoId,
    ],
  );

  const toggleWatchLater = useCallback(async () => {
    if (!authHeader) return;
    if (watchLaterBusy) return;

    const next = !(watchLater === true);
    setWatchLaterBusy(true);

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
      toast({
        variant: next ? "success" : "info",
        title: next ? "Added to Watch Later." : "Removed from Watch Later.",
      });
    } catch (e) {
      toast({
        variant: "error",
        title: "Watch Later failed.",
        description: (e as Error).message || "Action failed",
      });
    } finally {
      setWatchLaterBusy(false);
    }
  }, [authHeader, toast, videoId, watchLater, watchLaterBusy]);

  const startOver = useCallback(() => {
    if (!authHeader) return;
    const el = videoRef.current;
    if (!el) return;
    if (!Number.isFinite(el.duration) || el.duration <= 0) return;

    el.currentTime = 0;
    setResumeAt(null);
    resumeAppliedRef.current = true;
    toast({ variant: "info", title: "Restarted from the beginning." });
    void sendProgress(0, el.duration);
  }, [authHeader, sendProgress, toast]);

  const onAddToQueue = useCallback(() => {
    if (!video) return;
    addToQueue({ videoId, title: video.title });
    toast({ variant: "success", title: "Added to queue." });
  }, [toast, video, videoId]);

  const onPlayNext = useCallback(() => {
    if (!video) return;
    playNext({ videoId, title: video.title }, videoId);
    toast({ variant: "success", title: "Will play next." });
  }, [toast, video, videoId]);

  const onCopyWatchLink = useCallback(async () => {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}${watchPath}`
        : watchPath;

    try {
      await navigator.clipboard.writeText(url);
      toast({ variant: "success", title: "Link copied." });
    } catch {
      toast({
        variant: "error",
        title: "Clipboard blocked.",
        description: "Copy the link from the address bar instead.",
      });
    }
  }, [toast, watchPath]);

  const onCopyTimestampLink = useCallback(async () => {
    const seconds = Math.max(0, Math.floor(videoRef.current?.currentTime ?? 0));
    const params = new URLSearchParams();
    if (normalizedGroupId) params.set("groupId", normalizedGroupId);
    params.set("t", String(seconds));

    const href = `/watch/${encodeURIComponent(videoId)}?${params.toString()}`;
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}${href}`
        : href;

    try {
      await navigator.clipboard.writeText(url);
      toast({ variant: "success", title: "Timestamp link copied." });
    } catch {
      toast({
        variant: "error",
        title: "Clipboard blocked.",
        description: url,
      });
    }
  }, [normalizedGroupId, toast, videoId]);

  const onCopyQueueLink = useCallback(async () => {
    if (queueItems.length === 0) {
      toast({ variant: "error", title: "Queue is empty." });
      return;
    }

    const limited = queueItems.slice(0, MAX_SHARE_ITEMS);
    const encodedIds = encodeQueueIds(limited);
    const href = `/queue?ids=${encodedIds}`;
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}${href}`
        : href;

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
  }, [queueItems, toast]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className={cx("h-8 w-72", ui.skeleton)} />
        <div className={cx("aspect-video w-full", ui.skeleton)} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-5">
        <div className={cx(ui.banner.base, ui.banner.error, "p-5")}>
          <div className="text-sm font-medium">Couldn’t load this video</div>
          <div className="mt-1 text-sm text-muted-foreground">{error}</div>
          <div className="mt-4 flex gap-2">
            <Link
              href="/"
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Back
            </Link>
            <button
              type="button"
              onClick={() => location.reload()}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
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

  const creatorUserId = (video.creatorUserId ?? "").trim() || null;
  const creatorDisplayName = (video.creatorDisplayName ?? "").trim();
  const creatorName = creatorDisplayName || (creatorUserId ? shortId(creatorUserId) : null);
  const viewCountLabel = `${formatViewCount(video.viewCount) ?? "—"} views`;
  const tags = Array.isArray(video.tags)
    ? video.tags
        .filter((it): it is string => typeof it === "string" && Boolean(it.trim()))
        .slice(0, 10)
    : [];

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
              <span className="rounded-full border border-border bg-surface px-2 py-1 text-[10px] font-medium text-muted-foreground">
                {viewCountLabel}
              </span>
            </div>

            {creatorUserId && creatorName ? (
              <Link
                href={`/channel/${encodeURIComponent(creatorUserId)}`}
                className="inline-flex min-w-0 max-w-full items-center gap-2 pt-1 text-sm text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <UserAvatar
                  src={video.creatorAvatarUrl ?? null}
                  name={creatorName}
                  alt={creatorName}
                  size={28}
                />
                <span className="min-w-0 truncate font-medium">{creatorName}</span>
              </Link>
            ) : null}

            {tags.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {tags.map((tag) => (
                  <Link
                    key={tag}
                    href={`/tags/${encodeURIComponent(tag)}`}
                    className="rounded-full border border-border bg-surface px-2 py-1 text-[11px] font-medium text-muted-foreground transition hover:border-muted-foreground/40 hover:text-foreground"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>
            ) : null}

            {video.description ? (
              <div className="text-sm text-muted-foreground">{video.description}</div>
            ) : null}
            {authHeader && resumeAt && resumeAt > 0 && startAtSeconds === null ? (
              <div className="text-xs text-muted-foreground">
                Resume available at{" "}
                <span className="text-foreground">{formatSeconds(resumeAt)}</span>.
              </div>
            ) : null}
            {authHeader && groupBadges.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <div className="text-xs text-muted-foreground">In groups:</div>
                {groupBadges.map((g) => (
                  <Link
                    key={g.groupId}
                    href={`/groups/${encodeURIComponent(g.groupId)}`}
                    className="rounded-full border border-border bg-surface px-2 py-1 text-[11px] font-medium text-muted-foreground transition hover:border-muted-foreground/40 hover:text-foreground"
                  >
                    {g.name}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            {authHeader ? (
              <button
                type="button"
                onClick={() => void toggleWatchLater()}
                disabled={watchLaterBusy}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                {watchLater === true ? "★ Saved" : "☆ Watch later"}
              </button>
            ) : (
              <Link
                href={loginHref(watchPath)}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                Log in to save
              </Link>
            )}
            <button
              type="button"
              onClick={onAddToQueue}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Add to queue
            </button>
            <button
              type="button"
              onClick={onPlayNext}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Play next
            </button>
            <button
              type="button"
              onClick={() => void onCopyWatchLink()}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Share
            </button>
            <button
              type="button"
              onClick={() => void onCopyTimestampLink()}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              title="Copy link at current time"
            >
              Copy time
            </button>
            <label className="sr-only" htmlFor="watch-playback-rate">
              Playback speed
            </label>
            <select
              id="watch-playback-rate"
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              value={String(playbackRate)}
              onChange={(e) => setPlaybackRate(Number(e.target.value))}
            >
              {PLAYBACK_RATES.map((rate) => (
                <option key={rate} value={String(rate)}>
                  {rate}×
                </option>
              ))}
            </select>
            {authHeader && resumeAt && resumeAt > 0 && startAtSeconds === null ? (
              <button
                type="button"
                onClick={startOver}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                Start over
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                refreshPlaybackUrl().catch((e) =>
                  toast({
                    variant: "error",
                    title: "Refresh failed.",
                    description: String(e),
                  }),
                );
              }}
              disabled={playbackRefreshBusy}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              {playbackRefreshBusy ? "Refreshing…" : "Refresh link"}
            </button>
          </div>
        </div>

        {video.status !== "published" ? (
          <div className={cx(ui.banner.base, ui.banner.info)}>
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
	          <VideoPlayer
	            src={playback.url}
	            title={video.title}
	            videoRef={videoRef}
	            playbackRate={playbackRate}
	            onPlaybackRateChange={setPlaybackRate}
	            onLoadedMetadata={onLoadedMetadata}
	            onPlay={onPlay}
	            onPause={onPause}
	            onEnded={onEnded}
            onRequestRetry={refreshPlaybackUrl}
          />

          {upNextVisible && nextVideo ? (
            <div className="absolute inset-0 flex items-end justify-end bg-black/50 p-4 sm:p-6">
              <div className="w-full max-w-sm rounded-2xl border border-border bg-surface/95 p-4 text-foreground shadow-sm backdrop-blur">
                <div className="text-xs font-semibold text-muted-foreground">
                  Up next
                  {contextNextVideo &&
                  normalizedGroupId &&
                  nextVideo.videoId === contextNextVideo.videoId ? (
                    <span className="font-normal">
                      {contextGroupName ? ` in ${contextGroupName}` : " in this group"}
                    </span>
                  ) : null}
                </div>

                <div className="mt-3 flex gap-3">
                  <div className="w-32 shrink-0 overflow-hidden rounded-xl border border-border bg-surface-2">
                    <VideoCover thumbnailUrl={nextVideo.thumbnailUrl} />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">
                      {nextVideo.title}
                    </div>
                    <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {nextVideo.description || "—"}
                    </div>
                    {autoplayNextEnabled && upNextCountdownSeconds !== null ? (
                      <div className="mt-2 text-xs text-muted-foreground">
                        Playing next in{" "}
                        <span className="text-foreground">
                          {upNextCountdownSeconds}s
                        </span>
                        …
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={autoplayNextEnabled}
                      className={ui.control.checkbox}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        setAutoplayNextEnabled(enabled);
                        if (
                          enabled &&
                          upNextVisible &&
                          upNextCountdownSeconds === null
                        ) {
                          setUpNextCountdownSeconds(5);
                        }
                      }}
                    />
                    Autoplay next
                  </label>

                  <div className="flex flex-wrap gap-2">
                    {autoplayNextEnabled && upNextCountdownSeconds !== null ? (
                      <button
                        type="button"
                        onClick={cancelUpNext}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                      >
                        Cancel
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={playNextNow}
                      className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
                    >
                      Play next
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {autoplay === "blocked" ? (
            <div className="absolute inset-0 grid place-items-center bg-black/40 p-6">
              <button
                type="button"
                onClick={() => {
                  userPausedRef.current = false;
                  void attemptAutoplay();
                }}
                className={cx(ui.button.base, ui.button.primary, "px-5 py-3 text-sm font-semibold shadow-sm")}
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

        <div
          id="groups"
          className="scroll-mt-24 rounded-2xl border border-border bg-surface p-5"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="text-sm font-semibold">Groups</div>
              <div className="mt-1 text-xs text-muted-foreground">
                Add or remove this video from your groups.
              </div>
            </div>
            <Link
              href="/groups"
              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
            >
              My groups
            </Link>
          </div>

          {!authHeader ? (
            <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4">
              <div className="text-sm font-medium">Log in to manage groups</div>
              <div className="mt-1 text-sm text-muted-foreground">
                Only the uploader can edit group membership.
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link
                  href={loginHref(watchPath)}
                  className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                >
                  Log in
                </Link>
                <Link
                  href="/"
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                >
                  Back to Browse
                </Link>
              </div>
            </div>
          ) : videoGroupsForbidden ? (
            <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
              Group membership is available for videos you uploaded.
            </div>
          ) : myGroupsLoading || videoGroupsLoading ? (
            <div className="mt-4 space-y-2">
              <div className={cx("h-10", ui.skeleton)} />
              <div className={cx("h-10", ui.skeleton)} />
              <div className={cx("h-10", ui.skeleton)} />
            </div>
          ) : myGroupsError ? (
            <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
              Couldn’t load your groups. {myGroupsError}
            </div>
          ) : myGroups.length === 0 ? (
            <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4">
              <div className="text-sm font-medium">No groups yet</div>
              <div className="mt-1 text-sm text-muted-foreground">
                Create a group to organize your uploads.
              </div>
              <div className="mt-4">
                <Link
                  href="/groups"
                  className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                >
                  Create a group
                </Link>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {groupEditBlocked ? (
                <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                  Group editing is blocked for this video.
                </div>
              ) : null}

              <div className="grid gap-2 sm:grid-cols-2">
                {myGroups.map((g) => {
                  const checked = selectedGroupIds.has(g.groupId);
                  const busy = Boolean(groupBusyById[g.groupId]);
                  const disabled = !canEditGroups || busy;
                  return (
                    <label
                      key={g.groupId}
                      className={cx(
                        "flex items-start gap-3 rounded-xl border border-border bg-surface-2 p-3",
                        disabled ? "opacity-70" : "hover:border-muted-foreground/40",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        className={ui.control.checkbox}
                        onChange={(e) =>
                          void toggleGroupMembership(g.groupId, e.target.checked)
                        }
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">
                          {g.name}
                        </span>
                        {typeof g.videoCount === "number" ? (
                          <span className="block text-xs text-muted-foreground">
                            {g.videoCount} videos
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <div>
            Playback URL expires at{" "}
            <span className="text-foreground">{playback.expiresAt}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/upload"
              className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
            >
              Upload another
            </Link>
            <Link
              href="/"
              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
            >
              Back to Browse
            </Link>
          </div>
        </div>
      </div>

      {normalizedGroupId || showQueueRail || showMoreRail ? (
        <aside className="space-y-4 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-auto lg:pr-1">
          {showQueueRail ? (
            <details
              ref={queueDetailsRef}
              className="rounded-2xl border border-border bg-surface p-4"
            >
              <summary className="list-none text-sm font-semibold [&::-webkit-details-marker]:hidden">
                Queue{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  ({queueItems.length})
                </span>
              </summary>

              <div className="mt-3 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <Link
                    href="/queue"
                    className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  >
                    Open queue
                  </Link>
                  <button
                    type="button"
                    className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                    onClick={() => void onCopyQueueLink()}
                    title="Copy queue link"
                  >
                    Copy link
                  </button>
                  <button
                    type="button"
                    className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                    onClick={() => {
                      clearQueue();
                      toast({ variant: "info", title: "Queue cleared." });
                    }}
                  >
                    Clear
                  </button>
                </div>

                <div className="space-y-2">
                  {queueItems.map((it, idx) => {
                    const active = it.videoId === videoId;
                    return (
                      <div
                        key={it.videoId}
                        className={cx(
                          "flex items-center gap-2 rounded-xl border p-2",
                          active
                            ? "border-accent/40 bg-accent/10"
                            : "border-border bg-surface",
                        )}
                      >
                        <Link
                          href={`/watch/${encodeURIComponent(it.videoId)}`}
                          className="flex min-w-0 flex-1 items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="w-24 shrink-0 overflow-hidden rounded-lg border border-border bg-surface-2">
                            <VideoCover thumbnailUrl={it.thumbnailUrl ?? null} />
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold">
                              {normalizeQueueTitle(it)}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                              {active ? "Now playing" : it.videoId}
                            </div>
                          </div>
                        </Link>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                            onClick={() => moveQueueItem(it.videoId, idx - 1)}
                            disabled={idx === 0}
                            aria-label="Move up"
                            title="Move up"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                            onClick={() => moveQueueItem(it.videoId, idx + 1)}
                            disabled={idx === queueItems.length - 1}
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
                            ×
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </details>
          ) : null}

          {normalizedGroupId ? (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <div className="text-sm font-semibold">
                  Up next{contextGroupName ? ` in ${contextGroupName}` : ""}
                </div>
                <Link
                  href={`/groups/${encodeURIComponent(normalizedGroupId)}`}
                  className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                >
                  Open group
                </Link>
              </div>

              {contextLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className={cx("h-20", ui.skeleton)} />
                  ))}
                </div>
              ) : contextError ? (
                <div className={cx(ui.banner.base, ui.banner.error)}>
                  <div className="font-medium">Couldn’t load group context</div>
                  <div className="mt-1 text-muted-foreground">{contextError}</div>
                </div>
              ) : contextVideos.length === 0 ? (
                <div className="rounded-2xl border border-border bg-surface p-4 text-xs text-muted-foreground">
                  This group has no videos yet.
                </div>
              ) : contextItems.length === 0 ? (
                <div className="rounded-2xl border border-border bg-surface p-4 text-xs text-muted-foreground">
                  {contextVideos.some((v) => v.videoId === videoId)
                    ? "You’re at the end of this group."
                    : "This video isn’t part of the selected group."}
                </div>
              ) : (
                <div className="space-y-2">
                  {contextItems.map((v) => (
                    <MoreVideoRow
                      key={v.videoId}
                      video={v}
                      href={`/watch/${encodeURIComponent(v.videoId)}?groupId=${encodeURIComponent(normalizedGroupId)}`}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {showMoreRail ? (
            <div className="space-y-4">
              <div className="flex items-baseline justify-between gap-3">
                <div className="text-sm font-semibold">More videos</div>
                <div className="text-xs text-muted-foreground">Latest</div>
              </div>
              {moreVideos.loading ? (
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div
                      key={i}
                      className={cx("h-20", ui.skeleton)}
                    />
                  ))}
                </div>
              ) : moreVideoItems.length === 0 ? null : (
                <div className="space-y-2">
                  {moreVideoItems.map((v) => (
                    <MoreVideoRow key={v.videoId} video={v} />
                  ))}
                  {moreVideos.hasMore ? (
                    <button
                      type="button"
                      onClick={moreVideos.loadMore}
                      disabled={moreVideos.loadingMore}
                      className={cx(
                        "w-full",
                        ui.button.base,
                        ui.button.secondary,
                        ui.button.md,
                      )}
                    >
                      {moreVideos.loadingMore ? "Loading…" : "Load more"}
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}
