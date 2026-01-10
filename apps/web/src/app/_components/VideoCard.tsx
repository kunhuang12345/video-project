"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatWhen } from "@/lib/formatWhen";
import { recordWatchHistory, removeWatchHistory, useWatchHistory } from "@/lib/history";
import { formatViewCount, shortId } from "@/lib/p5Discoverability";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem, type GroupVisibility } from "@/lib/groupModels";
import { addToQueue, getQueueItems, playNext } from "@/lib/queue";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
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

type VideoGroupsResponse = { items?: Array<{ groupId?: string; name?: string }> };

function extractVideoGroupIds(data: unknown): string[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as VideoGroupsResponse;
  const items = Array.isArray(raw.items) ? raw.items : [];
  const ids: string[] = [];
  for (const it of items) {
    const groupId = typeof it?.groupId === "string" ? it.groupId : null;
    if (groupId) ids.push(groupId);
  }
  return ids;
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

  const [likeCount, setLikeCount] = useState<number | null>(() => {
    const n = typeof video.likeCount === "number" ? video.likeCount : Number(video.likeCount);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.floor(n);
  });

  const [likedByMe, setLikedByMe] = useState<boolean | null>(() =>
    typeof video.likedByMe === "boolean" ? video.likedByMe : null,
  );
  const [likeBusy, setLikeBusy] = useState(false);

  const [watchedByMe, setWatchedByMe] = useState<boolean | null>(() =>
    typeof video.watchedByMe === "boolean" ? video.watchedByMe : null,
  );
  const [watchBusy, setWatchBusy] = useState(false);

  useEffect(() => {
    const n = typeof video.likeCount === "number" ? video.likeCount : Number(video.likeCount);
    setLikeCount(Number.isFinite(n) && n >= 0 ? Math.floor(n) : null);
    setLikedByMe(typeof video.likedByMe === "boolean" ? video.likedByMe : null);
    setWatchedByMe(typeof video.watchedByMe === "boolean" ? video.watchedByMe : null);
  }, [video.likeCount, video.likedByMe, video.videoId, video.watchedByMe]);

  const statsLabel = useMemo(() => {
    const likes = likeCount === null ? null : `${formatViewCount(likeCount) ?? likeCount} likes`;
    return likes ? `${viewCountLabel} • ${likes}` : viewCountLabel;
  }, [likeCount, viewCountLabel]);

  const title = highlightQuery ? highlightText(video.title, highlightQuery) : video.title;
  const description = video.description
    ? highlightQuery
      ? highlightText(video.description, highlightQuery)
      : video.description
    : "—";

  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  const [open, setOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  const [myGroups, setMyGroups] = useState<GroupListItem[]>([]);
  const [myGroupsLoading, setMyGroupsLoading] = useState(false);
  const [myGroupsError, setMyGroupsError] = useState<string | null>(null);

  const [videoGroupIds, setVideoGroupIds] = useState<string[]>([]);
  const [videoGroupsLoading, setVideoGroupsLoading] = useState(false);
  const [videoGroupsForbidden, setVideoGroupsForbidden] = useState(false);

  const [groupsQuery, setGroupsQuery] = useState("");
  const [groupBusyById, setGroupBusyById] = useState<Record<string, boolean>>({});
  const [groupEditBlocked, setGroupEditBlocked] = useState(false);

  const [createGroupName, setCreateGroupName] = useState("");
  const [createGroupVisibility, setCreateGroupVisibility] = useState<GroupVisibility>("private");
  const [createGroupBusy, setCreateGroupBusy] = useState(false);

  const closeMenu = useCallback(() => {
    const el = detailsRef.current;
    if (el) el.open = false;
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const refresh = () => queueMicrotask(() => setToken(getStoredAuthToken()));
    const onStorage = (e: StorageEvent) => {
      if (e.key === null) return;
      if (e.key === "vedio.authToken.v1") refresh();
    };

    window.addEventListener("vedio:auth-token-changed", refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("vedio:auth-token-changed", refresh);
      window.removeEventListener("storage", onStorage);
    };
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

  const onToggleLike = useCallback(async () => {
    closeMenu();

    if (likeBusy) return;

    const stored = token ?? getStoredAuthToken();
    if (!stored) {
      toast({ variant: "info", title: "Log in to like videos." });
      return;
    }

    setToken(stored);
    const auth = bearerToken(stored);

    const prevLiked = likedByMe === true;
    const nextLiked = !prevLiked;
    const prevCount = likeCount ?? 0;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

    setLikedByMe(nextLiked);
    setLikeCount(nextCount);

    setLikeBusy(true);
    try {
      const res = await fetch(apiPath(`/v1/me/likes/${encodeURIComponent(video.videoId)}`), {
        method: nextLiked ? "PUT" : "DELETE",
        headers: { accept: "application/json", Authorization: auth },
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        throw new Error("UNAUTHORIZED");
      }

      if (res.status === 404) throw new Error("NOT_FOUND");
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);

      toast({ variant: nextLiked ? "success" : "info", title: nextLiked ? "Liked." : "Unliked." });
    } catch (e) {
      setLikedByMe(prevLiked);
      setLikeCount(prevCount);

      const msg = (e as Error).message;
      toast({
        variant: "error",
        title: msg === "UNAUTHORIZED" ? "Session expired." : "Like failed.",
        description: msg === "NOT_FOUND" ? "This video isn’t available." : undefined,
      });
    } finally {
      setLikeBusy(false);
    }
  }, [closeMenu, likeBusy, likeCount, likedByMe, toast, token, video.videoId]);

  const history = useWatchHistory();
  const watchedFromHistory = useMemo(
    () => history.some((it) => it.videoId === video.videoId),
    [history, video.videoId],
  );
  const watched = useMemo(() => {
    if (!token) return false;
    if (watchedByMe !== null) return watchedByMe;
    return watchedFromHistory;
  }, [token, watchedByMe, watchedFromHistory]);

  const onToggleWatched = useCallback(async () => {
    closeMenu();

    if (watchBusy) return;

    const stored = token ?? getStoredAuthToken();
    if (!stored) {
      toast({ variant: "info", title: "Log in to mark watched." });
      return;
    }

    setToken(stored);
    const auth = bearerToken(stored);

    const prevWatched = watched;
    const nextWatched = !prevWatched;
    const prevLocal = prevWatched;

    setWatchedByMe(nextWatched);
    if (nextWatched) recordWatchHistory(video.videoId);
    else removeWatchHistory(video.videoId);

    setWatchBusy(true);
    try {
      const res = await fetch(apiPath(`/v1/me/history/${encodeURIComponent(video.videoId)}`), {
        method: nextWatched ? "PUT" : "DELETE",
        headers: {
          accept: "application/json",
          Authorization: auth,
          ...(nextWatched ? { "content-type": "application/json" } : null),
        },
        body: nextWatched ? JSON.stringify({ watchedAt: new Date().toISOString() }) : undefined,
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        throw new Error("UNAUTHORIZED");
      }

      if (res.status === 404) throw new Error("NOT_AVAILABLE");
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);

      toast({
        variant: nextWatched ? "success" : "info",
        title: nextWatched ? "Marked watched." : "Marked unwatched.",
      });
    } catch (e) {
      const msg = (e as Error).message;
      setWatchedByMe(prevWatched);
      if (prevLocal) recordWatchHistory(video.videoId);
      else removeWatchHistory(video.videoId);

      toast({
        variant: "error",
        title: msg === "UNAUTHORIZED" ? "Session expired." : "Update failed.",
        description: msg === "NOT_AVAILABLE" ? "History isn’t available yet." : undefined,
      });
    } finally {
      setWatchBusy(false);
    }
  }, [closeMenu, toast, token, video.videoId, watchBusy, watched]);

  const onOpenSave = useCallback(() => {
    closeMenu();
    setSaveOpen(true);
  }, [closeMenu]);

  const onCloseSave = useCallback(() => {
    if (createGroupBusy) return;
    setSaveOpen(false);
    setGroupsQuery("");
    setGroupEditBlocked(false);
    setVideoGroupsForbidden(false);
  }, [createGroupBusy]);

  useEffect(() => {
    if (!saveOpen && !open) return;
    setToken(getStoredAuthToken());
  }, [open, saveOpen]);

  useEffect(() => {
    if (!saveOpen) return;
    if (!authHeader) return;

    setMyGroups([]);
    setMyGroupsError(null);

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

        if (!res.ok) throw new Error(`Load failed: ${res.status}`);
        const data = (await res.json()) as unknown;
        setMyGroups(extractGroupItems(data));
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setMyGroupsError((e as Error).message || "Failed to load playlists");
      } finally {
        setMyGroupsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, saveOpen]);

  useEffect(() => {
    if (!saveOpen) return;
    if (!authHeader) return;

    setVideoGroupIds([]);
    setVideoGroupsForbidden(false);

    const ac = new AbortController();
    (async () => {
      try {
        setVideoGroupsLoading(true);
        const res = await fetch(
          apiPath(`/v1/me/videos/${encodeURIComponent(video.videoId)}/groups`),
          {
            signal: ac.signal,
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          return;
        }

        if (res.status === 404) {
          setVideoGroupsForbidden(true);
          return;
        }

        if (!res.ok) return;
        const data = (await res.json()) as unknown;
        setVideoGroupIds(extractVideoGroupIds(data));
      } catch {
        // ignore
      } finally {
        setVideoGroupsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, saveOpen, video.videoId]);

  const selectedGroupIds = useMemo(() => new Set(videoGroupIds), [videoGroupIds]);

  const filteredGroups = useMemo(() => {
    const q = groupsQuery.trim().toLowerCase();
    if (!q) return myGroups;
    return myGroups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groupsQuery, myGroups]);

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
            `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(video.videoId)}`,
          ),
          {
            method: checked ? "PUT" : "DELETE",
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          setVideoGroupIds(prevIds);
          return;
        }

        if (res.status === 404) {
          setGroupEditBlocked(true);
          setVideoGroupIds(prevIds);
          toast({
            variant: "error",
            title: "Save blocked.",
            description: "Saving this video to playlists isn’t available yet.",
          });
          return;
        }

        if (!res.ok) throw new Error(`Request failed: ${res.status}`);

        toast({
          variant: checked ? "success" : "info",
          title: checked ? "Saved to playlist." : "Removed from playlist.",
        });
      } catch (e) {
        setVideoGroupIds(prevIds);
        toast({
          variant: "error",
          title: "Playlist update failed.",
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
    [authHeader, groupBusyById, groupEditBlocked, toast, video.videoId, videoGroupIds, videoGroupsForbidden],
  );

  const onCreateGroup = useCallback(async () => {
    if (!authHeader) return;

    const name = createGroupName.trim();
    if (!name) {
      toast({ variant: "error", title: "Playlist name is required." });
      return;
    }
    if (name.length > 200) {
      toast({ variant: "error", title: "Playlist name is too long." });
      return;
    }

    setCreateGroupBusy(true);
    try {
      const res = await fetch(apiPath("/v1/me/groups"), {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ name, visibility: createGroupVisibility }),
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        return;
      }

      if (!res.ok) throw new Error(`Create failed: ${res.status}`);

      const created = (await res.json().catch(() => null)) as
        | { groupId?: unknown; name?: unknown }
        | null;
      const groupId =
        created && typeof created.groupId === "string" ? created.groupId : null;
      if (!groupId) throw new Error("Create failed: missing groupId");

      const groupName =
        created && typeof created.name === "string" && created.name.trim()
          ? created.name.trim()
          : name;

      setMyGroups((prev) => [
        { groupId, name: groupName, visibility: createGroupVisibility },
        ...prev.filter((g) => g.groupId !== groupId),
      ]);
      setCreateGroupName("");
      setCreateGroupVisibility("private");

      setVideoGroupIds((prev) => (prev.includes(groupId) ? prev : [...prev, groupId]));
      setGroupBusyById((prev) => ({ ...prev, [groupId]: true }));

      try {
        const addRes = await fetch(
          apiPath(
            `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(video.videoId)}`,
          ),
          {
            method: "PUT",
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );

        if (addRes.status === 401 || addRes.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          return;
        }

        if (addRes.status === 404) {
          setGroupEditBlocked(true);
          toast({
            variant: "error",
            title: "Save blocked.",
            description: "Saving this video to playlists isn’t available yet.",
          });
          return;
        }

        if (!addRes.ok) throw new Error(`Save failed: ${addRes.status}`);
        toast({ variant: "success", title: "Saved to playlist." });
      } catch (e) {
        toast({
          variant: "error",
          title: "Save failed.",
          description: (e as Error).message || "Request failed",
        });
      } finally {
        setGroupBusyById((prev) => {
          const next = { ...prev };
          delete next[groupId];
          return next;
        });
      }
    } catch (e) {
      toast({
        variant: "error",
        title: "Create playlist failed.",
        description: (e as Error).message || "Request failed",
      });
    } finally {
      setCreateGroupBusy(false);
    }
  }, [authHeader, createGroupName, createGroupVisibility, toast, video.videoId]);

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
          watched={watched}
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
          <span className="min-w-0 truncate">{statsLabel}</span>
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
          <button
            type="button"
            className={menuItemClass}
            onClick={() => void onToggleLike()}
            disabled={likeBusy}
            role="menuitem"
          >
            {likeBusy ? "Saving…" : likedByMe === true ? "Unlike" : "Like"}
          </button>
          <button
            type="button"
            className={menuItemClass}
            onClick={() => void onToggleWatched()}
            disabled={watchBusy}
            role="menuitem"
          >
            {watchBusy ? "Saving…" : watched ? "Mark unwatched" : "Mark watched"}
          </button>
          <button
            type="button"
            className={menuItemClass}
            onClick={onOpenSave}
            role="menuitem"
          >
            Save to playlist
          </button>
          <div className="my-2 h-px bg-border" />
          <Link href="/queue" className={menuItemClass} onClick={closeMenu} role="menuitem">
            Open queue
          </Link>
        </div>
      </details>

      {saveOpen ? (
        <div className="fixed inset-0 z-40 bg-black/40 p-4" role="presentation" onClick={onCloseSave}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Save to playlist"
            className="mx-auto w-full max-w-lg rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Save to playlist</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Add or remove this video from your playlists.
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseSave}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Close
              </button>
            </div>

            {!authHeader ? (
              <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4">
                <div className="text-sm font-medium">Log in to save to playlists</div>
                <div className="mt-1 text-sm text-muted-foreground">
                  This action requires an account.
                </div>
                <div className="mt-4 flex justify-end">
                  <Link href="/login" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
                    Log in
                  </Link>
                </div>
              </div>
            ) : videoGroupsForbidden ? (
              <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                Saving this video to playlists isn’t available yet.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  {myGroups.length > 0 ? (
                    <input
                      value={groupsQuery}
                      onChange={(e) => setGroupsQuery(e.target.value)}
                      placeholder="Search playlists"
                      className={cx(ui.control.base, "sm:w-64")}
                      aria-label="Search playlists"
                      disabled={createGroupBusy}
                    />
                  ) : null}

                  <div className="flex w-full gap-2">
                    <input
                      value={createGroupName}
                      onChange={(e) => setCreateGroupName(e.target.value)}
                      placeholder="New playlist name"
                      className={cx(ui.control.base, "flex-1")}
                      aria-label="New playlist name"
                      disabled={createGroupBusy}
                    />
                    <select
                      value={createGroupVisibility}
                      onChange={(e) => setCreateGroupVisibility(e.target.value as GroupVisibility)}
                      className={cx(ui.control.base, "w-32")}
                      aria-label="Playlist visibility"
                      disabled={createGroupBusy}
                    >
                      <option value="private">Private</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="public">Public</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void onCreateGroup()}
                      disabled={createGroupBusy}
                      className={cx(ui.button.base, ui.button.primary, ui.button.sm, "shrink-0")}
                    >
                      {createGroupBusy ? "Creating…" : "Create"}
                    </button>
                  </div>
                </div>

                {myGroupsLoading || videoGroupsLoading ? (
                  <div className="space-y-2">
                    <div className={cx("h-10", ui.skeleton)} />
                    <div className={cx("h-10", ui.skeleton)} />
                    <div className={cx("h-10", ui.skeleton)} />
                  </div>
                ) : myGroupsError ? (
                  <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                    Couldn’t load your playlists. {myGroupsError}
                  </div>
                ) : myGroups.length === 0 ? (
                  <div className="rounded-xl border border-border bg-surface-2 p-4">
                    <div className="text-sm font-medium">No playlists yet</div>
                    <div className="mt-1 text-sm text-muted-foreground">
                      Create a playlist to start saving videos.
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {groupEditBlocked ? (
                      <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                        Playlist saving is blocked for this video.
                      </div>
                    ) : null}

                    <div className="grid gap-2 sm:grid-cols-2">
                      {filteredGroups.length === 0 ? (
                        <div className="sm:col-span-2 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                          No playlists match “{groupsQuery.trim()}”.
                        </div>
                      ) : null}

                      {filteredGroups.map((g) => {
                        const checked = selectedGroupIds.has(g.groupId);
                        const busy = Boolean(groupBusyById[g.groupId]);
                        const disabled = busy || groupEditBlocked;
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
                              <span className="block truncate text-sm font-medium">{g.name}</span>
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
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
