"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import VideoFiltersPanel from "@/app/_components/VideoFiltersPanel";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { useHybridList } from "@/lib/hybridList";
import { parseVideoSort, type VideoSort } from "@/lib/p5Discoverability";
import {
  buildVideoFiltersBaseQuery,
  buildVideoFiltersQueryString,
  parseUnwatchedFilter,
} from "@/lib/videoFilters";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

export default function FollowedTagsFeedClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const sort: VideoSort = useMemo(() => parseVideoSort(searchParams.get("sort")), [searchParams]);
  const unwatched = useMemo(
    () => parseUnwatchedFilter(searchParams.get("unwatched")),
    [searchParams],
  );

  const feedPath = useMemo(
    () =>
      `/tags/following/feed${buildVideoFiltersQueryString({
        sort,
        unwatched,
      })}`,
    [sort, unwatched],
  );

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    if (token) return;
    router.replace(loginHref(feedPath));
  }, [feedPath, router, token]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref(feedPath));
  }, [feedPath, router]);

  const baseQuery = useMemo(() => buildVideoFiltersBaseQuery({ sort, unwatched }), [sort, unwatched]);

  const list = useHybridList<VideoListItem>({
    enabled: Boolean(authHeader),
    key: `followed-tags-feed:${sort}:${unwatched}:${Boolean(authHeader)}`,
    endpoint: "/v1/me/followed-tags/videos",
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized,
    extractItems: extractVideoItems,
    notFoundMessage: "Followed tags feed isn’t available yet.",
  });

  const replaceFilters = useCallback(
    (next: { sort: VideoSort; unwatched: boolean }) => {
      router.replace(
        `/tags/following/feed${buildVideoFiltersQueryString({
          sort: next.sort,
          unwatched: next.unwatched,
        })}`,
      );
    },
    [router],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Followed tags feed</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            New videos matching the tags you follow.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/tags" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Browse tags
          </Link>
          <Link href="/library" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Library
          </Link>
        </div>
      </div>

      <VideoFiltersPanel
        sort={sort}
        duration=""
        uploaded=""
        unwatched={unwatched}
        showDuration={false}
        showUploaded={false}
        allowUnwatched
        onChange={(next) => {
          if (!authHeader) {
            toast({ variant: "info", title: "Log in to use this feed." });
            router.replace(loginHref(feedPath));
            return;
          }
          replaceFilters({ sort: next.sort, unwatched: next.unwatched });
        }}
      />

      {list.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className={cx("h-56", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState title="Couldn’t load feed" message={list.error} />
      ) : list.items.length === 0 ? (
        <EmptyState
          title="Nothing here yet"
          description="Follow some tags and new videos will appear here."
          actions={
            <Link href="/tags" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
              Browse tags
            </Link>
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
