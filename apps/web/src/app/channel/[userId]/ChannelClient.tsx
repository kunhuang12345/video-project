"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import UserAvatar from "@/app/_components/UserAvatar";
import VideoCard from "@/app/_components/VideoCard";
import VideoSortToggle from "@/app/_components/VideoSortToggle";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { apiPath } from "@/lib/apiBasePath";
import { useHybridList } from "@/lib/hybridList";
import { parseVideoSort, shortId, sortToParam, type VideoSort } from "@/lib/p5Discoverability";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type PublicUserResponse = {
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  publishedVideoCount?: number | null;
  bio?: string | null;
  links?: unknown;
  featuredVideoId?: string | null;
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

export default function ChannelClient({ userId }: { userId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const q = (searchParams.get("q") ?? "").trim();
  const sort: VideoSort = useMemo(
    () => parseVideoSort(searchParams.get("sort")),
    [searchParams],
  );

  const [profile, setProfile] = useState<PublicUserResponse | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [featuredVideo, setFeaturedVideo] = useState<VideoListItem | null>(null);
  const [featuredVideoError, setFeaturedVideoError] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        setProfileError(null);
        const res = await fetch(apiPath(`/v1/users/${encodeURIComponent(userId)}`), {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });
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
  }, [userId]);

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
    if (q) params.set("q", q);
    const sortParam = sortToParam(sort);
    if (sortParam) params.set("sort", sortParam);
    return params.toString();
  }, [q, sort]);

  const list = useHybridList<VideoListItem>({
    enabled: true,
    key: `channel:${userId}:${q}:${sort}`,
    endpoint: `/v1/users/${encodeURIComponent(userId)}/videos`,
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    notFoundMessage: "Channel not found.",
    extractItems: extractVideoItems,
  });

  const inputRef = useRef<HTMLInputElement | null>(null);

  const onApplyQ = useCallback(
    (nextQ: string, nextSort: VideoSort = sort) => {
      const trimmed = nextQ.trim();
      router.replace(
        `/channel/${encodeURIComponent(userId)}${buildQueryString({
          q: trimmed ? trimmed : null,
          sort: sortToParam(nextSort),
        })}`,
      );
    },
    [router, sort, userId],
  );

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      onApplyQ(inputRef.current?.value ?? "");
    },
    [onApplyQ],
  );

  const onChangeSort = useCallback(
    (next: VideoSort) => {
      onApplyQ(q, next);
    },
    [onApplyQ, q],
  );

  return (
    <div className="space-y-6">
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
                {publishedCountLabel}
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
          <VideoSortToggle sort={sort} onChange={onChangeSort} />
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

      <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
        <input
          key={q}
          ref={inputRef}
          defaultValue={q}
          placeholder="Search this channel…"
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
        {q ? (
          <button
            type="button"
            onClick={() => onApplyQ("", sort)}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Clear
          </button>
        ) : null}
      </form>

      {list.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className={cx("h-56", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState title="Couldn’t load channel" message={list.error} />
      ) : list.items.length === 0 ? (
        <EmptyState
          title={q ? "No results" : "No published videos yet"}
          description={
            q
              ? `No published videos matched “${q}”.`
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
                highlightQuery={q || undefined}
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
