"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { apiPath } from "@/lib/apiBasePath";
import { clearDownloads, removeDownload, useDownloads } from "@/lib/downloads";
import { clearWatchHistory, type WatchHistoryItem, useWatchHistory } from "@/lib/history";
import { useHybridList } from "@/lib/hybridList";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";
import VideoCard from "../_components/VideoCard";
import VideoCover from "../_components/VideoCover";
import UserAvatar from "../_components/UserAvatar";
import { cx, ui } from "../_components/ui/uiClasses";
import { EmptyState, ErrorState } from "../_components/ui/states";
import { useToast } from "../_components/ui/toast";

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
};

type WatchLaterApiItem = VideoApiItem;

type ContinueWatchingApiItem = VideoApiItem & {
  positionSeconds?: number;
  durationSeconds?: number;
  updatedAt?: string;
};

type WatchLaterListResponse = { items?: WatchLaterApiItem[] };
type ContinueWatchingListResponse = { items?: ContinueWatchingApiItem[] };
type FollowedTagsApiItem = { tag?: string; createdAt?: string };
type FollowedTagsListResponse = { items?: FollowedTagsApiItem[] };

type FollowingApiItem = {
  userId?: unknown;
  displayName?: unknown;
  avatarUrl?: unknown;
  followedAt?: unknown;
  notifyEnabled?: unknown;
  notify_enabled?: unknown;
  followerCount?: unknown;
  follower_count?: unknown;
};

type FollowingUser = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  followedAt: string;
  notifyEnabled: boolean | null;
  followerCount: number | null;
};

function normalizeFollowingUsers(data: unknown): FollowingUser[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const items = Array.isArray(raw.items) ? raw.items : [];

  return items.flatMap((it): FollowingUser[] => {
    if (!it || typeof it !== "object") return [];
    const obj = it as FollowingApiItem;
    const userId = typeof obj.userId === "string" ? obj.userId : null;
    if (!userId) return [];

    const displayName =
      typeof obj.displayName === "string" && obj.displayName.trim() ? obj.displayName.trim() : userId;
    const avatarUrl = typeof obj.avatarUrl === "string" ? obj.avatarUrl : null;
    const followedAt = typeof obj.followedAt === "string" ? obj.followedAt : new Date().toISOString();

    const notifyRaw =
      typeof obj.notifyEnabled === "boolean"
        ? obj.notifyEnabled
        : typeof obj.notify_enabled === "boolean"
          ? obj.notify_enabled
          : null;

    const followerCountRaw =
      typeof obj.followerCount === "number"
        ? obj.followerCount
        : typeof obj.follower_count === "number"
          ? obj.follower_count
          : Number(obj.followerCount ?? obj.follower_count);
    const followerCount =
      Number.isFinite(followerCountRaw) && followerCountRaw >= 0 ? Math.floor(followerCountRaw) : null;

    return [{ userId, displayName, avatarUrl, followedAt, notifyEnabled: notifyRaw, followerCount }];
  });
}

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
  const searchParams = useSearchParams();
  const { toast } = useToast();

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
  const [followedTags, setFollowedTags] = useState<Array<{ tag: string; createdAt: string }> | null>(
    null,
  );
  const [removingWatchLater, setRemovingWatchLater] = useState<string | null>(null);
  const [clearingWatchLater, setClearingWatchLater] = useState(false);
  const [clearingProgress, setClearingProgress] = useState<string | null>(null);

  const tabParam = (searchParams.get("tab") ?? "").toLowerCase();
  const tab =
    tabParam === "continue"
      ? "continue"
      : tabParam === "later"
        ? "later"
        : tabParam === "following"
          ? "following"
        : tabParam === "history"
          ? "history"
          : tabParam === "downloads"
            ? "downloads"
          : tabParam === "likes"
            ? "likes"
          : "all";

  const setTabAndUrl = useCallback(
    (next: "all" | "continue" | "later" | "history" | "downloads" | "likes" | "following") => {
      try {
        const params = new URLSearchParams(searchParams.toString());
        if (next === "all") params.delete("tab");
        else params.set("tab", next);
        const qs = params.toString();
        router.replace(qs ? `/library?${qs}` : "/library");
      } catch {
        router.replace(next === "all" ? "/library" : `/library?tab=${next}`);
      }
    },
    [router, searchParams],
  );

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref("/library"));
  }, [router]);

  const likedList = useHybridList<VideoListItem>({
    enabled: Boolean(authHeader) && (tab === "all" || tab === "likes"),
    key: `likes:${Boolean(authHeader)}`,
    endpoint: "/v1/me/likes",
    baseQuery: "",
    pageSize: 24,
    maxLimit: 200,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized,
    extractItems: extractVideoItems,
    notFoundMessage: "Likes aren’t available yet.",
  });

  const [followingSort, setFollowingSort] = useState<"recent" | "name" | "followers">("recent");
  const [unfollowedById, setUnfollowedById] = useState<Record<string, boolean>>({});
  const [unfollowBusyById, setUnfollowBusyById] = useState<Record<string, boolean>>({});
  const [notifyOverrideById, setNotifyOverrideById] = useState<Record<string, boolean>>({});
  const [notifyBusyById, setNotifyBusyById] = useState<Record<string, boolean>>({});
  const [notifyBlocked, setNotifyBlocked] = useState(false);

  const followingList = useHybridList<FollowingUser>({
    enabled: Boolean(authHeader) && tab === "following",
    key: `following:${Boolean(authHeader)}`,
    endpoint: "/v1/me/following",
    baseQuery: "",
    pageSize: 50,
    maxLimit: 200,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized,
    extractItems: normalizeFollowingUsers,
    notFoundMessage: "Following isn’t available yet.",
  });

  useEffect(() => {
    if (tab !== "following") return;
    setFollowingSort("recent");
    setUnfollowedById({});
    setUnfollowBusyById({});
    setNotifyOverrideById({});
    setNotifyBusyById({});
    setNotifyBlocked(false);
  }, [tab]);

  const visibleFollowing = useMemo(() => {
    const base = followingList.items.filter((it) => !unfollowedById[it.userId]);
    const sorted = [...base];

    if (followingSort === "name") {
      sorted.sort((a, b) => a.displayName.localeCompare(b.displayName));
    } else if (followingSort === "followers") {
      sorted.sort((a, b) => {
        const af = a.followerCount ?? -1;
        const bf = b.followerCount ?? -1;
        if (bf !== af) return bf - af;
        return a.displayName.localeCompare(b.displayName);
      });
    }

    return sorted;
  }, [followingList.items, followingSort, unfollowedById]);

  const onUnfollow = useCallback(
    async (userId: string) => {
      if (!authHeader) return;
      if (unfollowBusyById[userId]) return;
      if (!confirm("Unfollow this creator?")) return;

      setUnfollowBusyById((prev) => ({ ...prev, [userId]: true }));
      try {
        const res = await fetch(apiPath(`/v1/me/following/${encodeURIComponent(userId)}`), {
          method: "DELETE",
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }
        if (!res.ok) throw new Error(`Unfollow failed: ${res.status}`);

        setUnfollowedById((prev) => ({ ...prev, [userId]: true }));
        toast({ variant: "info", title: "Unfollowed." });
      } catch (e) {
        toast({
          variant: "error",
          title: "Unfollow failed.",
          description: (e as Error).message || "Request failed",
        });
      } finally {
        setUnfollowBusyById((prev) => {
          const next = { ...prev };
          delete next[userId];
          return next;
        });
      }
    },
    [authHeader, onUnauthorized, toast, unfollowBusyById],
  );

  const onToggleNotify = useCallback(
    async (userId: string, enabled: boolean) => {
      if (!authHeader) return;
      if (notifyBlocked) return;
      if (notifyBusyById[userId]) return;

      const prev = notifyOverrideById[userId];
      setNotifyOverrideById((p) => ({ ...p, [userId]: enabled }));
      setNotifyBusyById((p) => ({ ...p, [userId]: true }));

      try {
        const res = await fetch(apiPath(`/v1/me/following/${encodeURIComponent(userId)}`), {
          method: "PATCH",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ notifyEnabled: enabled }),
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }

        if (res.status === 404) {
          setNotifyBlocked(true);
          throw new Error("NOT_AVAILABLE");
        }

        if (!res.ok) throw new Error(`Update failed: ${res.status}`);
      } catch (e) {
        const msg = (e as Error).message;
        setNotifyOverrideById((p) => {
          const next = { ...p };
          if (prev === undefined) delete next[userId];
          else next[userId] = prev;
          return next;
        });
        toast({
          variant: "error",
          title: "Update failed.",
          description: msg === "NOT_AVAILABLE" ? "Notification preferences aren’t available yet." : msg,
        });
      } finally {
        setNotifyBusyById((p) => {
          const next = { ...p };
          delete next[userId];
          return next;
        });
      }
    },
    [authHeader, notifyBlocked, notifyBusyById, notifyOverrideById, onUnauthorized, toast],
  );

  const history = useWatchHistory();
  const [historyDetailsById, setHistoryDetailsById] = useState<Record<string, VideoListItem>>(
    {},
  );
  const downloads = useDownloads();
  const [downloadBusyById, setDownloadBusyById] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (history.length === 0) return;

    const missing = history
      .map((it) => it.videoId)
      .filter((id) => !historyDetailsById[id])
      .slice(0, 12);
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
            setHistoryDetailsById((prev) => ({
              ...prev,
              [raw.videoId as string]: {
                videoId: raw.videoId as string,
                title: typeof raw.title === "string" ? raw.title : "Untitled",
                description: typeof raw.description === "string" ? raw.description : "",
                status: typeof raw.status === "string" ? raw.status : "unknown",
                createdAt: typeof raw.createdAt === "string" ? raw.createdAt : null,
                publishedAt: typeof raw.publishedAt === "string" ? raw.publishedAt : null,
                thumbnailUrl: typeof raw.thumbnailUrl === "string" ? raw.thumbnailUrl : null,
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
  }, [history, historyDetailsById]);

  useEffect(() => {
    const stored = getStoredAuthToken();
    if (!stored) {
      if (tab === "downloads") {
        setLoading(false);
        setError(null);
        return;
      }
      router.replace(loginHref("/library"));
      return;
    }
    setToken(stored);
  }, [router, tab]);

  const refresh = useCallback(async () => {
    if (!authHeader) return;
    setLoading(true);
    setError(null);
    try {
      const [wlRes, cwRes, tagsRes] = await Promise.all([
        fetch(apiPath("/v1/me/watch-later"), {
          headers: { accept: "application/json", Authorization: authHeader },
        }),
        fetch(apiPath("/v1/me/continue-watching"), {
          headers: { accept: "application/json", Authorization: authHeader },
        }),
        fetch(apiPath("/v1/me/followed-tags"), {
          headers: { accept: "application/json", Authorization: authHeader },
        }),
      ]);

      if (
        wlRes.status === 401 ||
        wlRes.status === 403 ||
        cwRes.status === 401 ||
        cwRes.status === 403 ||
        tagsRes.status === 401 ||
        tagsRes.status === 403
      ) {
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
          const dur = Number(raw.durationSeconds);
          if (!Number.isFinite(pos) || pos <= 0) return [];
          if (!Number.isFinite(dur) || dur <= 0) return [];
          return [
            {
              ...normalizeVideoListItem(raw),
              positionSeconds: pos,
              durationSeconds: Math.max(1, Math.floor(dur)),
              updatedAt: raw.updatedAt ?? new Date().toISOString(),
            },
          ];
        });
        setContinueWatching(nextContinueWatching);
      } else {
        setContinueWatching([]);
        errors.push(`Continue Watching failed (${cwRes.status})`);
      }

      if (tagsRes.ok) {
        const data = (await tagsRes.json()) as FollowedTagsListResponse;
        const items = Array.isArray(data.items) ? data.items : [];
        const parsed = items.flatMap((raw) => {
          const tag = typeof raw.tag === "string" ? raw.tag.trim() : "";
          if (!tag) return [];
          const createdAt =
            typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString();
          return [{ tag, createdAt }];
        });
        setFollowedTags(parsed);
      } else if (tagsRes.status === 404) {
        setFollowedTags([]);
      } else {
        setFollowedTags([]);
        errors.push(`Followed tags failed (${tagsRes.status})`);
      }

      if (errors.length > 0) setError(errors.join(" · "));
    } catch (e) {
      setError((e as Error).message || "Failed to load library");
    } finally {
      setLoading(false);
    }
  }, [authHeader, router]);

  useEffect(() => {
    if (tab === "downloads") return;
    refresh().catch(() => setError("Failed to load library"));
  }, [refresh, tab]);

  const onDownloadNow = useCallback(
    async (videoId: string) => {
      if (downloadBusyById[videoId]) return;
      setDownloadBusyById((prev) => ({ ...prev, [videoId]: true }));

      let downloadUrl: string | null = null;
      try {
        const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/download-url`), {
          headers: {
            accept: "application/json",
            ...(authHeader ? { Authorization: authHeader } : {}),
          },
        });

        if (res.status === 404) {
          toast({ variant: "error", title: "Download not available yet." });
          return;
        }
        if (!res.ok) throw new Error(`Request failed: ${res.status}`);

        const data = (await res.json()) as unknown;
        const url =
          data && typeof data === "object" && "url" in (data as Record<string, unknown>)
            ? String((data as Record<string, unknown>).url ?? "").trim()
            : "";
        if (!url) throw new Error("Missing download URL");
        downloadUrl = url;

        const a = document.createElement("a");
        a.href = url;
        a.download = "";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();

        toast({ variant: "success", title: "Download started." });
      } catch (e) {
        const msg = (e as Error).message || "Action failed";
        toast({
          variant: "error",
          title: "Download failed.",
          description: downloadUrl ? `${msg}\n${downloadUrl}` : msg,
        });
      } finally {
        setDownloadBusyById((prev) => {
          const next = { ...prev };
          delete next[videoId];
          return next;
        });
      }
    },
    [authHeader, downloadBusyById, toast],
  );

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
        toast({ variant: "info", title: "Removed from Watch Later." });
      } catch (e) {
        setError((e as Error).message || "Remove failed");
      } finally {
        setRemovingWatchLater(null);
      }
    },
    [authHeader, removingWatchLater, router, toast],
  );

  const clearAllWatchLater = useCallback(async () => {
    if (!authHeader) return;
    if (clearingWatchLater) return;
    if (!confirm("Clear your entire Watch Later list?")) return;

    setClearingWatchLater(true);
    setError(null);

    try {
      const res = await fetch(apiPath("/v1/me/watch-later"), {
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
        setError(`Clear failed: ${res.status}`);
        return;
      }

      setWatchLater([]);
      toast({ variant: "success", title: "Cleared Watch Later." });
    } catch (e) {
      setError((e as Error).message || "Clear failed");
    } finally {
      setClearingWatchLater(false);
    }
  }, [authHeader, clearingWatchLater, router, toast]);

  const clearProgress = useCallback(
    async (videoId: string, durationSeconds: number) => {
      if (!authHeader) return;
      if (clearingProgress) return;

      setClearingProgress(videoId);
      setError(null);

      try {
        const res = await fetch(apiPath(`/v1/me/watch-progress/${encodeURIComponent(videoId)}`), {
          method: "PUT",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({
            positionSeconds: Math.max(0, Math.floor(durationSeconds)),
            durationSeconds: Math.max(1, Math.floor(durationSeconds)),
          }),
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          router.replace(loginHref("/library"));
          return;
        }

        if (!res.ok) {
          setError(`Clear progress failed: ${res.status}`);
          return;
        }

        setContinueWatching((prev) =>
          prev ? prev.filter((it) => it.videoId !== videoId) : prev,
        );
        toast({ variant: "success", title: "Progress cleared." });
      } catch (e) {
        setError((e as Error).message || "Clear progress failed");
      } finally {
        setClearingProgress(null);
      }
    },
    [authHeader, clearingProgress, router, toast],
  );

  if (!authHeader) return null;

  const historyItems = history;

  const buildHistoryCard = (it: WatchHistoryItem): VideoListItem => {
    const detail = historyDetailsById[it.videoId];
    if (detail) return detail;
    return {
      videoId: it.videoId,
      title: it.videoId,
      description: "",
      status: "unknown",
      createdAt: null,
      publishedAt: null,
      thumbnailUrl: null,
    };
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Library</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Your Watch Later list, Continue Watching, and device-local saves.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/profile"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Back to Profile
          </Link>
          <button
            type="button"
            onClick={() => refresh().catch(() => setError("Failed to refresh"))}
            className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
          >
            Refresh
          </button>
        </div>
      </div>

		      <div className="inline-flex rounded-xl border border-border bg-surface p-1 text-sm">
		        {[
		          { key: "all", label: "All" },
	            { key: "likes", label: "Liked" },
              { key: "following", label: "Following" },
		          { key: "downloads", label: "Downloads (this device)" },
		          { key: "continue", label: "Continue Watching" },
		          { key: "later", label: "Watch Later" },
		          { key: "history", label: "History (this device)" },
		        ].map((t) => {
	          const active = tab === t.key;
	          return (
	            <button
	              key={t.key}
		              type="button"
		              onClick={() =>
		                setTabAndUrl(
                      t.key as
                        | "all"
                        | "continue"
                        | "later"
                        | "history"
                        | "downloads"
                        | "likes"
                        | "following",
                    )
		              }
		              className={
		                active
		                  ? cx(ui.button.base, ui.button.secondary, ui.button.sm, "bg-background shadow-sm")
		                  : cx(ui.button.base, ui.button.ghost, ui.button.sm)
	              }
              aria-pressed={active}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {error ? (
        <ErrorState title="Library error" message={error} />
      ) : null}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className={cx("h-40", ui.skeleton)} />
          <div className={cx("h-40", ui.skeleton)} />
        </div>
      ) : (
        <div className="grid gap-6">
          {tab === "following" ? (
            <section className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Following</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Manage creators you follow. Unfollow and notification preferences apply immediately.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={followingSort}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setFollowingSort(raw === "name" || raw === "followers" ? raw : "recent");
                    }}
                    className={cx(ui.control.base, "h-10")}
                    aria-label="Sort followed creators"
                    disabled={followingList.loading}
                  >
                    <option value="recent">Most recent</option>
                    <option value="name">Name</option>
                    <option
                      value="followers"
                      disabled={!visibleFollowing.some((it) => it.followerCount !== null)}
                    >
                      Followers
                    </option>
                  </select>
                  <Link
                    href="/creators"
                    className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                  >
                    Find creators
                  </Link>
                </div>
              </div>

              {followingList.loading ? (
                <div className="grid gap-2">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className={cx("h-16", ui.skeleton)} />
                  ))}
                </div>
              ) : followingList.error ? (
                <ErrorState title="Couldn’t load Following" message={followingList.error} />
              ) : visibleFollowing.length === 0 ? (
                <EmptyState
                  title="Not following anyone yet"
                  description="Follow creators from their channel pages to see them here."
                  actions={
                    <Link
                      href="/creators"
                      className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                    >
                      Browse creators
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-4">
                  <div className="grid gap-2">
                    {visibleFollowing.map((it) => {
                      const notifyEnabled =
                        notifyOverrideById[it.userId] ?? it.notifyEnabled ?? true;
                      const unfollowBusy = Boolean(unfollowBusyById[it.userId]);
                      const notifyBusy = Boolean(notifyBusyById[it.userId]);
                      return (
                        <div
                          key={it.userId}
                          className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <Link
                            href={`/channel/${encodeURIComponent(it.userId)}`}
                            className="flex min-w-0 items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <UserAvatar
                              src={it.avatarUrl}
                              name={it.displayName}
                              alt={it.displayName}
                              size={32}
                              className="border-border"
                            />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold">{it.displayName}</div>
                              <div className="mt-1 truncate text-xs text-muted-foreground">
                                Followed {new Date(it.followedAt).toLocaleDateString()}
                                {typeof it.followerCount === "number"
                                  ? ` • ${it.followerCount} followers`
                                  : ""}
                              </div>
                            </div>
                          </Link>

                          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                            <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                              <input
                                type="checkbox"
                                checked={notifyEnabled}
                                onChange={(e) => void onToggleNotify(it.userId, e.target.checked)}
                                disabled={notifyBusy || unfollowBusy || notifyBlocked}
                                className={ui.control.checkbox}
                              />
                              Notify
                            </label>
                            <button
                              type="button"
                              onClick={() => void onUnfollow(it.userId)}
                              disabled={unfollowBusy || notifyBusy}
                              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                            >
                              {unfollowBusy ? "Unfollowing…" : "Unfollow"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {followingList.hasMore ? (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={followingList.loadMore}
                        disabled={followingList.loadingMore}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
                      >
                        {followingList.loadingMore ? "Loading…" : "Load more"}
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
            </section>
          ) : null}

          {tab === "all" || tab === "downloads" ? (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Downloads (this device)</h2>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>{downloads.length} items</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!confirm("Clear Downloads on this device?")) return;
                      clearDownloads();
                      toast({ variant: "info", title: "Downloads cleared." });
                    }}
                    disabled={downloads.length === 0}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Clear
                  </button>
                </div>
              </div>

              {downloads.length > 0 ? (
                <div className="space-y-2">
                  {downloads.map((it) => (
                    <div
                      key={it.videoId}
                      className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <Link
                        href={`/watch/${encodeURIComponent(it.videoId)}`}
                        className="flex min-w-0 items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="w-28 shrink-0 overflow-hidden rounded-xl border border-border bg-surface-2 sm:w-32">
                          <VideoCover thumbnailUrl={it.thumbnailUrl ?? null} />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{it.title || it.videoId}</div>
                          <div className="mt-1 truncate text-xs text-muted-foreground">
                            Saved {new Date(it.savedAt).toLocaleString()}
                          </div>
                        </div>
                      </Link>

                      <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                        <button
                          type="button"
                          onClick={() => void onDownloadNow(it.videoId)}
                          disabled={Boolean(downloadBusyById[it.videoId])}
                          className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                        >
                          {downloadBusyById[it.videoId] ? "Starting…" : "Download file"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            removeDownload(it.videoId);
                            toast({ variant: "info", title: "Removed from Downloads." });
                          }}
                          className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No downloads saved yet"
                  description="Save a video from its watch page to pin it here on this device."
                />
              )}
            </section>
          ) : null}

          {tab === "all" || tab === "history" ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">History (this device)</h2>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>{historyItems.length} items</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!confirm("Clear local watch history on this device?")) return;
                      clearWatchHistory();
                      toast({ variant: "info", title: "History cleared." });
                    }}
                    disabled={historyItems.length === 0}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Clear
                  </button>
                </div>
              </div>

              {historyItems.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {historyItems.map((it) => (
                    <div key={it.videoId} className="space-y-2">
                      <VideoCard
                        video={buildHistoryCard(it)}
                        href={`/watch/${encodeURIComponent(it.videoId)}`}
                      />
                      <div className="text-xs text-muted-foreground">
                        Watched {new Date(it.watchedAt).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No local history yet"
                  description="Watch a video to start building History on this device."
                />
              )}
            </section>
          ) : null}

	          {tab === "all" && followedTags && followedTags.length > 0 ? (
	            <section className="space-y-3">
	              <div className="flex items-center justify-between">
	                <h2 className="text-lg font-semibold">Followed tags</h2>
	                <div className="flex items-center gap-2">
	                  <span className="text-xs text-muted-foreground">
	                    {followedTags.length} tags
	                  </span>
	                  <Link
	                    href="/tags/following/feed"
	                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
	                  >
	                    Open feed
	                  </Link>
	                </div>
	              </div>
	              <div className="flex flex-wrap gap-2">
	                {followedTags.map((it) => (
	                  <Link
                    key={it.tag}
                    href={`/tags/${encodeURIComponent(it.tag)}`}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                  >
                    #{it.tag}
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {tab === "all" || tab === "continue" ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Continue Watching</h2>
                <span className="text-xs text-muted-foreground">
                  {continueWatching?.length ?? 0} items
                </span>
              </div>
              {continueWatching && continueWatching.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {continueWatching.map((item) => (
                    <div key={item.videoId} className="space-y-2">
                      <VideoCard
                        video={item}
                        href={`/watch/${item.videoId}`}
                        progress={{
                          positionSeconds: item.positionSeconds,
                          durationSeconds: item.durationSeconds,
                        }}
                      />
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>
                            Resume at {formatSeconds(item.positionSeconds)}
                          </span>
                          <span>{new Date(item.updatedAt).toLocaleString()}</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-accent"
                            style={{
                              width: `${Math.max(
                                0,
                                Math.min(
                                  100,
                                  Math.round(
                                    (item.positionSeconds /
                                      item.durationSeconds) *
                                      100,
                                  ),
                                ),
                              )}%`,
                            }}
                          />
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={clearingProgress === item.videoId}
                            onClick={() =>
                              clearProgress(
                                item.videoId,
                                item.durationSeconds,
                              ).catch(() => setError("Clear progress failed"))
                            }
                            className={cx(
                              ui.button.base,
                              ui.button.secondary,
                              ui.button.xs,
                            )}
                          >
                            {clearingProgress === item.videoId
                              ? "Clearing…"
                              : "Start over"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="Nothing to resume yet"
                  description="Watch a video to start tracking progress."
                />
              )}
            </section>
          ) : null}

          {tab === "all" || tab === "later" ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Watch Later</h2>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>{watchLater?.length ?? 0} items</span>
                  <button
                    type="button"
                    onClick={() => void clearAllWatchLater()}
                    disabled={
                      !watchLater ||
                      watchLater.length === 0 ||
                      clearingWatchLater
                    }
                    className={cx(
                      ui.button.base,
                      ui.button.secondary,
                      ui.button.xs,
                    )}
                  >
                    {clearingWatchLater ? "Clearing…" : "Clear all"}
                  </button>
                </div>
              </div>
              {watchLater && watchLater.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {watchLater.map((item) => (
                    <div key={item.videoId} className="space-y-2">
                      <VideoCard video={item} href={`/watch/${item.videoId}`} />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={removingWatchLater === item.videoId}
                          onClick={() =>
                            removeFromWatchLater(item.videoId).catch(() =>
                              setError("Remove failed"),
                            )
                          }
                          className={cx(
                            ui.button.base,
                            ui.button.secondary,
                            ui.button.xs,
                          )}
                        >
                          {removingWatchLater === item.videoId
                            ? "Removing…"
                            : "Remove"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="Your Watch Later list is empty"
                  description="Save videos from a watch page to find them here later."
                />
              )}
            </section>
          ) : null}

          {tab === "all" || tab === "likes" ? (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Liked</h2>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>{likedList.items.length} items</span>
                </div>
              </div>

              {likedList.loading ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className={cx("h-56", ui.skeleton)} />
                  ))}
                </div>
              ) : likedList.error ? (
                <div className={cx(ui.banner.base, ui.banner.error)}>
                  <div className="font-medium">Couldn’t load likes</div>
                  <div className="mt-1 text-muted-foreground">{likedList.error}</div>
                </div>
              ) : likedList.items.length === 0 ? (
                <EmptyState
                  title="No liked videos yet"
                  description="Tap Like on a video to save it here."
                />
              ) : (
                <div className="space-y-6">
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                    {likedList.items.map((item) => (
                      <VideoCard
                        key={item.videoId}
                        video={item}
                        href={`/watch/${encodeURIComponent(item.videoId)}`}
                        showStatus={false}
                      />
                    ))}
                  </div>

                  {likedList.hasMore ? (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={likedList.loadMore}
                        disabled={likedList.loadingMore}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
                      >
                        {likedList.loadingMore ? "Loading…" : "Load more"}
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
