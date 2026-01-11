"use client";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import GroupCard from "@/app/_components/GroupCard";
import UserAvatar from "@/app/_components/UserAvatar";
import VideoCard from "@/app/_components/VideoCard";
import VideoSortToggle from "@/app/_components/VideoSortToggle";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem } from "@/lib/groupModels";
import { useHybridList } from "@/lib/hybridList";
import { parseVideoSort, shortId, sortToParam, type VideoSort } from "@/lib/p5Discoverability";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type PublicUserResponse = {
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  publishedVideoCount?: number | null;
  followerCount?: number | null;
  bio?: string | null;
  links?: unknown;
  featuredVideoId?: string | null;
  featuredPlaylistId?: string | null;
  followedByMe?: boolean;
};

type TopTag = { tag: string; publishedVideoCount: number };

type ProfileLink = { label: string; url: string };

function normalizeLinks(raw: unknown): ProfileLink[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((it): ProfileLink[] => {
      if (typeof it === "string") {
        const url = it.trim();
        if (!url) return [];
        return [{ label: "", url }];
      }
      if (!it || typeof it !== "object") return [];
      const obj = it as Record<string, unknown>;
      const url = typeof obj.url === "string" ? obj.url.trim() : "";
      if (!url) return [];
      const label = typeof obj.label === "string" ? obj.label.trim() : "";
      return [{ label, url }];
    })
    .slice(0, 5);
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

function decodePlaylistName(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const raw = (data as Record<string, unknown>).name;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

function decodePlaylistDescription(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const raw = (data as Record<string, unknown>).description;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

export default function ChannelClient({ userId }: { userId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const tab = (searchParams.get("tab") ?? "").toLowerCase() === "playlists" ? "playlists" : "uploads";
  const uploadsQ = (searchParams.get("q") ?? "").trim();
  const playlistsQ = (searchParams.get("pq") ?? "").trim();
  const parsedSort: VideoSort = useMemo(
    () => parseVideoSort(searchParams.get("sort")),
    [searchParams],
  );
  const sort: VideoSort = parsedSort === "likes" ? "new" : parsedSort;

  const channelPath = useMemo(
    () =>
      `/channel/${encodeURIComponent(userId)}${buildQueryString({
        tab: tab === "playlists" ? "playlists" : null,
        q: uploadsQ ? uploadsQ : null,
        sort: sortToParam(sort),
        pq: playlistsQ ? playlistsQ : null,
      })}`,
    [playlistsQ, sort, tab, uploadsQ, userId],
  );

  useEffect(() => {
    if (parsedSort !== "likes") return;
    router.replace(
      `/channel/${encodeURIComponent(userId)}${buildQueryString({
        tab: tab === "playlists" ? "playlists" : null,
        q: uploadsQ ? uploadsQ : null,
        pq: playlistsQ ? playlistsQ : null,
      })}`,
    );
  }, [parsedSort, playlistsQ, router, tab, uploadsQ, userId]);

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    queueMicrotask(() => {
      setToken(getStoredAuthToken());
    });
  }, [userId]);

  const [profile, setProfile] = useState<PublicUserResponse | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [featuredVideo, setFeaturedVideo] = useState<VideoListItem | null>(null);
  const [featuredVideoError, setFeaturedVideoError] = useState<string | null>(null);
  const [featuredPlaylistName, setFeaturedPlaylistName] = useState<string | null>(null);
  const [featuredPlaylistDescription, setFeaturedPlaylistDescription] = useState<string | null>(null);

  const [followBusy, setFollowBusy] = useState(false);

  const onToggleFollow = useCallback(async () => {
    if (followBusy) return;
    if (!authHeader) {
      router.push(`/login?next=${encodeURIComponent(channelPath)}`);
      return;
    }

    const prevFollowed = profile?.followedByMe === true;
    const nextFollowed = !prevFollowed;
    const prevCountRaw = profile?.followerCount;
    const prevCount = typeof prevCountRaw === "number" ? prevCountRaw : Number(prevCountRaw);
    const baseCount = Number.isFinite(prevCount) && prevCount >= 0 ? Math.floor(prevCount) : 0;
    const nextCount = Math.max(0, baseCount + (nextFollowed ? 1 : -1));

    setFollowBusy(true);
    setProfile((prev) =>
      prev ? { ...prev, followedByMe: nextFollowed, followerCount: nextCount } : prev,
    );

    try {
      const res = await fetch(apiPath(`/v1/me/following/${encodeURIComponent(userId)}`), {
        method: nextFollowed ? "PUT" : "DELETE",
        headers: { accept: "application/json", Authorization: authHeader },
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        throw new Error("UNAUTHORIZED");
      }

      if (!res.ok) throw new Error(`Request failed: ${res.status}`);

      toast({
        variant: nextFollowed ? "success" : "info",
        title: nextFollowed ? "Followed." : "Unfollowed.",
      });
    } catch (e) {
      setProfile((prev) =>
        prev ? { ...prev, followedByMe: prevFollowed, followerCount: baseCount } : prev,
      );
      toast({
        variant: "error",
        title:
          (e as Error).message === "UNAUTHORIZED" ? "Session expired." : "Follow failed.",
      });
    } finally {
      setFollowBusy(false);
    }
  }, [authHeader, channelPath, followBusy, profile?.followedByMe, profile?.followerCount, router, toast, userId]);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        setProfileError(null);
        const fetchOnce = async (authorization?: string | null) =>
          fetch(apiPath(`/v1/users/${encodeURIComponent(userId)}`), {
            signal: ac.signal,
            headers: {
              accept: "application/json",
              ...(authorization ? { Authorization: authorization } : {}),
            },
          });

        let res = await fetchOnce(authHeader);
        if ((res.status === 401 || res.status === 403) && authHeader) {
          clearStoredAuthToken();
          setToken(null);
          res = await fetchOnce(null);
        }
        if (!res.ok) {
          if (res.status === 404) {
            setProfile(null);
            return;
          }
          throw new Error(`Channel header failed: ${res.status}`);
        }
        setProfile((await res.json()) as PublicUserResponse);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setProfileError((e as Error).message || "Channel header failed");
        }
      }
    })();

    return () => ac.abort();
  }, [authHeader, userId]);

  useEffect(() => {
    setFeaturedVideo(null);
    setFeaturedVideoError(null);

    const vid = (profile?.featuredVideoId ?? "").trim();
    if (!vid) return;

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(vid)}`), {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });
        if (!res.ok) {
          if (res.status === 404) return;
          throw new Error(`Featured video failed: ${res.status}`);
        }
        const data = (await res.json()) as unknown;
        const first = extractVideoItems({ items: [data] })[0] ?? null;
        if (!first) return;
        setFeaturedVideo(first);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setFeaturedVideoError((e as Error).message || "Featured video failed");
        }
      }
    })();

    return () => ac.abort();
  }, [profile?.featuredVideoId]);

  const featuredPlaylistId = (profile?.featuredPlaylistId ?? "").trim();
  const featuredPlaylistList = useHybridList<VideoListItem>({
    enabled: Boolean(featuredPlaylistId),
    key: `featured-playlist:${featuredPlaylistId}`,
    endpoint: `/v1/groups/${encodeURIComponent(featuredPlaylistId)}`,
    baseQuery: "",
    pageSize: 6,
    maxLimit: 6,
    notFoundMessage: "Featured playlist not available.",
    extractItems: extractVideoItems,
    onData: (data) => {
      setFeaturedPlaylistName((prev) => prev ?? decodePlaylistName(data));
      setFeaturedPlaylistDescription((prev) => prev ?? decodePlaylistDescription(data));
    },
  });

  useEffect(() => {
    setFeaturedPlaylistName(null);
    setFeaturedPlaylistDescription(null);
  }, [featuredPlaylistId]);

  const displayName = useMemo(() => {
    const raw = (profile?.displayName ?? "").trim();
    return raw ? raw : shortId(userId);
  }, [profile?.displayName, userId]);

  const bio = useMemo(() => (typeof profile?.bio === "string" ? profile.bio.trim() : ""), [
    profile?.bio,
  ]);

  const links = useMemo(() => normalizeLinks(profile?.links), [profile?.links]);

  const publishedCountLabel = useMemo(() => {
    const n = typeof profile?.publishedVideoCount === "number"
      ? profile.publishedVideoCount
      : Number(profile?.publishedVideoCount);
    if (!Number.isFinite(n) || n < 0) return "— videos";
    const rounded = Math.floor(n);
    return `${rounded} video${rounded === 1 ? "" : "s"}`;
  }, [profile?.publishedVideoCount]);

  const followerCountLabel = useMemo(() => {
    const n =
      typeof profile?.followerCount === "number"
        ? profile.followerCount
        : Number(profile?.followerCount);
    if (!Number.isFinite(n) || n < 0) return "— followers";
    const rounded = Math.floor(n);
    return `${rounded} follower${rounded === 1 ? "" : "s"}`;
  }, [profile?.followerCount]);

  const [topTags, setTopTags] = useState<TopTag[] | null>(null);
  const [topTagsLoading, setTopTagsLoading] = useState(false);
  const [topTagsError, setTopTagsError] = useState<string | null>(null);
  const [topTagsSupported, setTopTagsSupported] = useState(true);

  useEffect(() => {
    if (!topTagsSupported) return;

    const ac = new AbortController();
    (async () => {
      try {
        setTopTagsLoading(true);
        setTopTagsError(null);

        const res = await fetch(
          apiPath(`/v1/users/${encodeURIComponent(userId)}/top-tags?limit=8`),
          { signal: ac.signal, headers: { accept: "application/json" } },
        );

        if (res.status === 404) {
          setTopTagsSupported(false);
          setTopTags(null);
          return;
        }

        if (!res.ok) throw new Error(`Top tags failed: ${res.status}`);
        const data = (await res.json()) as unknown;
        const items =
          data && typeof data === "object" && "items" in data
            ? ((data as { items?: unknown }).items as unknown)
            : [];

        const parsed = Array.isArray(items)
          ? items.flatMap((it): TopTag[] => {
              if (!it || typeof it !== "object") return [];
              const obj = it as Record<string, unknown>;
              const tag = typeof obj.tag === "string" ? obj.tag.trim() : "";
              if (!tag) return [];
              const count = typeof obj.publishedVideoCount === "number"
                ? obj.publishedVideoCount
                : Number(obj.publishedVideoCount);
              if (!Number.isFinite(count) || count < 0) return [];
              return [{ tag, publishedVideoCount: Math.floor(count) }];
            })
          : [];

        setTopTags(parsed);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setTopTagsError((e as Error).message || "Failed to load top tags");
        setTopTags([]);
      } finally {
        setTopTagsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [topTagsSupported, userId]);

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (uploadsQ) params.set("q", uploadsQ);
    const sortParam = sortToParam(sort);
    if (sortParam) params.set("sort", sortParam);
    return params.toString();
  }, [sort, uploadsQ]);

  const list = useHybridList<VideoListItem>({
    enabled: tab === "uploads",
    key: `channel:${userId}:uploads:${uploadsQ}:${sort}`,
    endpoint: `/v1/users/${encodeURIComponent(userId)}/videos`,
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    notFoundMessage: "Channel not found.",
    extractItems: extractVideoItems,
  });

  const playlistsBaseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (playlistsQ) params.set("q", playlistsQ);
    return params.toString();
  }, [playlistsQ]);

  const playlistsList = useHybridList<GroupListItem>({
    enabled: tab === "playlists",
    key: `channel:${userId}:playlists:${playlistsQ}`,
    endpoint: `/v1/users/${encodeURIComponent(userId)}/groups`,
    baseQuery: playlistsBaseQuery,
    pageSize: 24,
    maxLimit: 200,
    notFoundMessage: "Channel not found.",
    extractItems: extractGroupItems,
  });

  const inputRef = useRef<HTMLInputElement | null>(null);

  const onSetTab = useCallback(
    (next: "uploads" | "playlists") => {
      router.replace(
        `/channel/${encodeURIComponent(userId)}${buildQueryString({
          tab: next === "playlists" ? "playlists" : null,
          q: uploadsQ ? uploadsQ : null,
          sort: sortToParam(sort),
          pq: playlistsQ ? playlistsQ : null,
        })}`,
      );
    },
    [playlistsQ, router, sort, uploadsQ, userId],
  );

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const raw = inputRef.current?.value ?? "";
      const trimmed = raw.trim();
      if (tab === "playlists") {
        router.replace(
          `/channel/${encodeURIComponent(userId)}${buildQueryString({
            tab: "playlists",
            q: uploadsQ ? uploadsQ : null,
            sort: sortToParam(sort),
            pq: trimmed ? trimmed : null,
          })}`,
        );
        return;
      }

      router.replace(
        `/channel/${encodeURIComponent(userId)}${buildQueryString({
          q: trimmed ? trimmed : null,
          sort: sortToParam(sort),
          pq: playlistsQ ? playlistsQ : null,
        })}`,
      );
    },
    [playlistsQ, router, sort, tab, uploadsQ, userId],
  );

  const onChangeSort = useCallback(
    (next: VideoSort) => {
      router.replace(
        `/channel/${encodeURIComponent(userId)}${buildQueryString({
          q: uploadsQ ? uploadsQ : null,
          sort: sortToParam(next),
          tab: tab === "playlists" ? "playlists" : null,
          pq: playlistsQ ? playlistsQ : null,
        })}`,
      );
    },
    [playlistsQ, router, tab, uploadsQ, userId],
  );

  return (
    <div className="space-y-6">
      {profile?.bannerUrl ? (
        <div className="overflow-hidden rounded-2xl border border-border bg-surface">
          <img
            src={profile.bannerUrl}
            alt=""
            className="h-28 w-full object-cover sm:h-40"
            loading="lazy"
          />
        </div>
      ) : null}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <UserAvatar
              src={profile?.avatarUrl ?? null}
              name={displayName}
              alt={displayName}
              size={44}
            />
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-semibold tracking-tight">
                {displayName}
              </h1>
              <div className="mt-1 text-sm text-muted-foreground">
                {publishedCountLabel} • {followerCountLabel}
              </div>
            </div>
          </div>

          {profileError ? (
            <div className="text-xs text-muted-foreground">{profileError}</div>
          ) : null}

          {bio || links.length > 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-4">
              {bio ? <div className="whitespace-pre-wrap text-sm">{bio}</div> : null}
              {links.length > 0 ? (
                <div className={bio ? "mt-3" : ""}>
                  <div className="text-xs font-medium text-muted-foreground">Links</div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {links.map((l) => (
                      <a
                        key={l.url}
                        href={l.url}
                        target="_blank"
                        rel="noreferrer"
                        className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                      >
                        {l.label || l.url}
                      </a>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {topTagsLoading ? (
            <div className={cx("h-16", ui.skeleton)} />
          ) : topTags && topTags.length > 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm font-semibold">Top tags</div>
                <span className="text-xs text-muted-foreground">{topTags.length} shown</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {topTags.map((t) => (
                  <Link
                    key={t.tag}
                    href={`/tags/${encodeURIComponent(t.tag)}`}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                    title={`${t.publishedVideoCount} published video${t.publishedVideoCount === 1 ? "" : "s"}`}
                  >
                    #{t.tag}
                  </Link>
                ))}
              </div>
            </div>
          ) : topTagsError ? (
            <div className="text-xs text-muted-foreground">{topTagsError}</div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {authHeader ? (
            <button
              type="button"
              onClick={() => void onToggleFollow()}
              disabled={followBusy || !profile}
              className={cx(
                ui.button.base,
                profile?.followedByMe === true ? ui.button.secondary : ui.button.primary,
                ui.button.sm,
              )}
            >
              {followBusy
                ? "Saving…"
                : profile?.followedByMe === true
                  ? "Following"
                  : "Follow"}
            </button>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(channelPath)}`}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Log in to follow
            </Link>
          )}
          <VideoSortToggle sort={sort} onChange={onChangeSort} allowLikes={false} />
          <Link
            href="/"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Back to Browse
          </Link>
        </div>
      </div>

      {(profile?.featuredVideoId ?? "").trim() ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Featured</h2>

          {featuredVideo ? (
            <div className="max-w-sm">
              <VideoCard
                video={featuredVideo}
                href={`/watch/${encodeURIComponent(featuredVideo.videoId)}`}
                showStatus={false}
              />
            </div>
          ) : featuredVideoError ? (
            <div className="text-xs text-muted-foreground">{featuredVideoError}</div>
          ) : (
            <div className={cx("h-44 max-w-sm", ui.skeleton)} />
          )}
        </section>
      ) : null}

      {featuredPlaylistId ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Featured playlist</h2>
            <Link
              href={`/playlists/${encodeURIComponent(featuredPlaylistId)}`}
              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
            >
              Open
            </Link>
          </div>

          {featuredPlaylistName ? (
            <div className="text-sm font-medium text-foreground">{featuredPlaylistName}</div>
          ) : null}

          {featuredPlaylistDescription ? (
            <div className="text-sm text-muted-foreground whitespace-pre-wrap">
              {featuredPlaylistDescription}
            </div>
          ) : null}

          {featuredPlaylistList.loading ? (
            <div className="flex gap-4 overflow-x-auto pb-2">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className={cx("h-44 w-72 shrink-0", ui.skeleton)} />
              ))}
            </div>
          ) : featuredPlaylistList.error ? (
            <div className="text-xs text-muted-foreground">{featuredPlaylistList.error}</div>
          ) : featuredPlaylistList.items.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-5 text-sm text-muted-foreground">
              No videos available in this playlist.
            </div>
          ) : (
            <div className="flex gap-4 overflow-x-auto pb-2">
              {featuredPlaylistList.items.map((v) => (
                <div key={v.videoId} className="w-72 shrink-0">
                  <VideoCard
                    video={v}
                    href={`/watch/${encodeURIComponent(v.videoId)}?groupId=${encodeURIComponent(featuredPlaylistId)}`}
                    showStatus={false}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onSetTab("uploads")}
          className={cx(
            ui.button.base,
            tab === "uploads" ? ui.button.primary : ui.button.secondary,
            ui.button.sm,
          )}
        >
          Uploads
        </button>
        <button
          type="button"
          onClick={() => onSetTab("playlists")}
          className={cx(
            ui.button.base,
            tab === "playlists" ? ui.button.primary : ui.button.secondary,
            ui.button.sm,
          )}
        >
          Playlists
        </button>
      </div>

      <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
        <input
          key={tab === "playlists" ? playlistsQ : uploadsQ}
          ref={inputRef}
          defaultValue={tab === "playlists" ? playlistsQ : uploadsQ}
          placeholder={tab === "playlists" ? "Search playlists…" : "Search this channel…"}
          className={[
            "w-full max-w-md rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          ].join(" ")}
        />
        <button
          type="submit"
          className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
        >
          Search
        </button>
        {(tab === "playlists" ? playlistsQ : uploadsQ) ? (
          <button
            type="button"
            onClick={() => {
              if (tab === "playlists") {
                router.replace(
                  `/channel/${encodeURIComponent(userId)}${buildQueryString({
                    tab: "playlists",
                    q: uploadsQ ? uploadsQ : null,
                    sort: sortToParam(sort),
                  })}`,
                );
                return;
              }
              router.replace(
                `/channel/${encodeURIComponent(userId)}${buildQueryString({
                  sort: sortToParam(sort),
                  pq: playlistsQ ? playlistsQ : null,
                })}`,
              );
            }}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Clear
          </button>
        ) : null}
      </form>

      {tab === "playlists" ? (
        playlistsList.loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className={cx("h-56", ui.skeleton)} />
            ))}
          </div>
        ) : playlistsList.error ? (
          <ErrorState title="Couldn’t load playlists" message={playlistsList.error} />
        ) : playlistsList.items.length === 0 ? (
          <EmptyState
            title={playlistsQ ? "No results" : "No public playlists yet"}
            description={
              playlistsQ
                ? `No public playlists matched “${playlistsQ}”.`
                : "This creator doesn’t have any public playlists yet."
            }
            actions={
              <Link
                href="/playlists"
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                Browse playlists
              </Link>
            }
          />
        ) : (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {playlistsList.items.map((g) => (
                <GroupCard
                  key={g.groupId}
                  group={g}
                  href={`/playlists/${encodeURIComponent(g.groupId)}`}
                  highlightQuery={playlistsQ || undefined}
                />
              ))}
            </div>

            {playlistsList.hasMore ? (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={playlistsList.loadMore}
                  disabled={playlistsList.loadingMore}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
                >
                  {playlistsList.loadingMore ? "Loading…" : "Load more"}
                </button>
              </div>
            ) : null}
          </div>
        )
      ) : list.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className={cx("h-56", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState title="Couldn’t load channel" message={list.error} />
      ) : list.items.length === 0 ? (
        <EmptyState
          title={uploadsQ ? "No results" : "No published videos yet"}
          description={
            uploadsQ
              ? `No published videos matched “${uploadsQ}”.`
              : "This creator hasn’t published any videos yet."
          }
        />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {list.items.map((v) => (
              <VideoCard
                key={v.videoId}
                video={v}
                href={`/watch/${encodeURIComponent(v.videoId)}`}
                showStatus={false}
                highlightQuery={uploadsQ || undefined}
              />
            ))}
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
