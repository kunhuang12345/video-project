"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import UserAvatar from "@/app/_components/UserAvatar";
import VideoCard from "@/app/_components/VideoCard";
import VideoFiltersPanel from "@/app/_components/VideoFiltersPanel";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { useToast } from "@/app/_components/ui/toast";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { apiPath } from "@/lib/apiBasePath";
import { useHybridList } from "@/lib/hybridList";
import { parseVideoSort, shortId, type VideoSort } from "@/lib/p5Discoverability";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import {
  buildVideoFiltersBaseQuery,
  buildVideoFiltersQueryString,
  parseDurationFilter,
  parseUploadedFilter,
  type DurationFilter,
  type UploadedFilter,
} from "@/lib/videoFilters";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type TopCreator = {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  publishedVideoCount: number;
};

export default function TagClient({ tag }: { tag: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const q = (searchParams.get("q") ?? "").trim();
  const duration: DurationFilter = useMemo(
    () => parseDurationFilter(searchParams.get("duration")),
    [searchParams],
  );
  const uploaded: UploadedFilter = useMemo(
    () => parseUploadedFilter(searchParams.get("uploaded")),
    [searchParams],
  );
  const sort: VideoSort = useMemo(
    () => parseVideoSort(searchParams.get("sort")),
    [searchParams],
  );

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);
  const [followed, setFollowed] = useState<boolean | null>(null);
  const [followBusy, setFollowBusy] = useState(false);
  const [followSupported, setFollowSupported] = useState(true);

  useEffect(() => {
    queueMicrotask(() => setToken(getStoredAuthToken()));
  }, []);

  useEffect(() => {
    if (!authHeader) {
      setFollowed(null);
      return;
    }
    if (!followSupported) return;

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath("/v1/me/followed-tags"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          setFollowed(null);
          return;
        }

        if (res.status === 404) {
          setFollowSupported(false);
          setFollowed(null);
          return;
        }

        if (!res.ok) return;
        const data = (await res.json()) as unknown;
        const items =
          data && typeof data === "object" && "items" in data
            ? ((data as { items?: unknown }).items as unknown)
            : [];
        const tags = Array.isArray(items)
          ? items
              .map((it) => (it && typeof it === "object" ? (it as Record<string, unknown>).tag : null))
              .filter((t): t is string => typeof t === "string")
          : [];
        setFollowed(tags.some((t) => t.trim().toLowerCase() === tag.trim().toLowerCase()));
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    })();

    return () => ac.abort();
  }, [authHeader, followSupported, tag]);

  const loginHref = useMemo(() => {
    const params = new URLSearchParams();
    const next = `/tags/${encodeURIComponent(tag)}${buildVideoFiltersQueryString({
      q,
      sort,
      duration,
      uploaded,
    })}`;
    params.set("next", next);
    return `/login?${params.toString()}`;
  }, [duration, q, sort, tag, uploaded]);

  const toggleFollow = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref);
      return;
    }
    if (!followSupported) {
      toast({ variant: "info", title: "Following tags isn’t available yet." });
      return;
    }
    if (followBusy) return;

    setFollowBusy(true);
    try {
      const isFollowed = Boolean(followed);
      const res = await fetch(apiPath(`/v1/me/followed-tags/${encodeURIComponent(tag)}`), {
        method: isFollowed ? "DELETE" : "PUT",
        headers: { accept: "application/json", Authorization: authHeader },
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        setFollowed(null);
        router.push(loginHref);
        return;
      }

      if (res.status === 404) {
        setFollowSupported(false);
        toast({ variant: "info", title: "Following tags isn’t available yet." });
        return;
      }

      if (!res.ok) throw new Error(`Follow failed: ${res.status}`);

      setFollowed(!isFollowed);
      toast({
        variant: "success",
        title: !isFollowed ? "Tag followed." : "Tag unfollowed.",
      });
    } catch (e) {
      toast({
        variant: "error",
        title: "Action failed.",
        description: (e as Error).message || "Follow failed",
      });
    } finally {
      setFollowBusy(false);
    }
  }, [authHeader, followBusy, followSupported, followed, loginHref, router, tag, toast]);

  const baseQuery = useMemo(() => {
    return buildVideoFiltersBaseQuery({ q, sort, duration, uploaded });
  }, [duration, q, sort, uploaded]);

  const [topCreators, setTopCreators] = useState<TopCreator[] | null>(null);
  const [topCreatorsLoading, setTopCreatorsLoading] = useState(false);
  const [topCreatorsError, setTopCreatorsError] = useState<string | null>(null);
  const [topCreatorsSupported, setTopCreatorsSupported] = useState(true);

  useEffect(() => {
    if (!topCreatorsSupported) return;

    const ac = new AbortController();
    (async () => {
      try {
        setTopCreatorsLoading(true);
        setTopCreatorsError(null);
        const res = await fetch(
          apiPath(`/v1/tags/${encodeURIComponent(tag)}/creators?limit=8`),
          {
            signal: ac.signal,
            headers: { accept: "application/json" },
          },
        );

        if (res.status === 404) {
          setTopCreatorsSupported(false);
          setTopCreators(null);
          return;
        }

        if (!res.ok) throw new Error(`Top creators failed: ${res.status}`);
        const data = (await res.json()) as unknown;
        const items =
          data && typeof data === "object" && "items" in data
            ? ((data as { items?: unknown }).items as unknown)
            : [];

        const parsed = Array.isArray(items)
          ? items.flatMap((it): TopCreator[] => {
              if (!it || typeof it !== "object") return [];
              const obj = it as Record<string, unknown>;
              const userId = typeof obj.userId === "string" ? obj.userId : "";
              if (!userId) return [];
              const rawName = typeof obj.displayName === "string" ? obj.displayName : "";
              const displayName = rawName.trim() ? rawName.trim() : shortId(userId);
              const avatarUrl = typeof obj.avatarUrl === "string" ? obj.avatarUrl : null;
              const count = typeof obj.publishedVideoCount === "number"
                ? obj.publishedVideoCount
                : Number(obj.publishedVideoCount);
              const publishedVideoCount = Number.isFinite(count) && count >= 0 ? Math.floor(count) : 0;
              return [{ userId, displayName, avatarUrl, publishedVideoCount }];
            })
          : [];

        setTopCreators(parsed);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setTopCreatorsError((e as Error).message || "Failed to load top creators");
        setTopCreators([]);
      } finally {
        setTopCreatorsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [tag, topCreatorsSupported]);

  const list = useHybridList<VideoListItem>({
    enabled: true,
    key: `tag:${tag}:${q}:${sort}:${duration}:${uploaded}`,
    endpoint: `/v1/tags/${encodeURIComponent(tag)}`,
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    notFoundMessage: "Tag not found (or has no published videos).",
    extractItems: extractVideoItems,
  });

  const inputRef = useRef<HTMLInputElement | null>(null);

  const replaceFilters = useCallback(
    (next: { q: string; sort: VideoSort; duration: DurationFilter; uploaded: UploadedFilter }) => {
      router.replace(
        `/tags/${encodeURIComponent(tag)}${buildVideoFiltersQueryString({
          q: next.q,
          sort: next.sort,
          duration: next.duration,
          uploaded: next.uploaded,
        })}`,
      );
    },
    [router, tag],
  );

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      replaceFilters({ q: inputRef.current?.value ?? "", sort, duration, uploaded });
    },
    [duration, replaceFilters, sort, uploaded],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Tag: <span className="text-muted-foreground">#{tag}</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            Browse published videos tagged <span className="text-foreground">#{tag}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void toggleFollow()}
            disabled={followBusy || (Boolean(authHeader) && !followSupported)}
            className={cx(
              ui.button.base,
              followed ? ui.button.secondary : ui.button.primary,
              ui.button.sm,
            )}
            title={followSupported ? "Follow this tag" : "Not available yet"}
          >
            {followBusy
              ? "Working…"
              : !authHeader
                ? "Log in to follow"
                : followed
                  ? "Unfollow"
                  : "Follow"}
          </button>
          <Link
            href="/"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Back to Browse
          </Link>
        </div>
      </div>

      <VideoFiltersPanel
        sort={sort}
        duration={duration}
        uploaded={uploaded}
        unwatched={false}
        allowUnwatched={false}
        onChange={(next) =>
          replaceFilters({ q, sort: next.sort, duration: next.duration, uploaded: next.uploaded })
        }
      />

      {topCreatorsLoading ? (
        <div className={cx("h-24", ui.skeleton)} />
      ) : topCreators && topCreators.length > 0 ? (
        <section className="rounded-2xl border border-border bg-surface p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold">Top creators</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Creators with the most published videos for #{tag}.
              </p>
            </div>
            <span className="text-xs text-muted-foreground">
              {topCreators.length} shown
            </span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {topCreators.map((c) => (
              <Link
                key={c.userId}
                href={`/channel/${encodeURIComponent(c.userId)}`}
                className={[
                  "flex items-center gap-3 rounded-2xl border border-border bg-surface-2/30 px-4 py-3 transition",
                  "hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                ].join(" ")}
              >
                <UserAvatar
                  src={c.avatarUrl ?? null}
                  name={c.displayName}
                  alt={c.displayName}
                  size={36}
                  className="border-border"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{c.displayName}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {c.publishedVideoCount} published video{c.publishedVideoCount === 1 ? "" : "s"}
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">Open →</span>
              </Link>
            ))}
          </div>
        </section>
      ) : topCreatorsError ? (
        <div className="text-xs text-muted-foreground">{topCreatorsError}</div>
      ) : null}

      <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
        <input
          key={q}
          ref={inputRef}
          defaultValue={q}
          placeholder="Search within this tag…"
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
            onClick={() => replaceFilters({ q: "", sort, duration, uploaded })}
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
        <ErrorState title="Couldn’t load tag" message={list.error} />
      ) : list.items.length === 0 ? (
        <EmptyState
          title={q ? "No results" : "No videos yet"}
          description={
            q
              ? `No published videos matched “${q}” in #${tag}.`
              : `No published videos are tagged #${tag} yet.`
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
