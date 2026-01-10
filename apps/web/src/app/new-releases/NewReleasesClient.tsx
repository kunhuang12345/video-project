"use client";

import Link from "next/link";
import { useMemo } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useHybridList } from "@/lib/hybridList";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

const BASE_QUERY = "sort=new&publishedWithinDays=7";

export default function NewReleasesClient() {
  const list = useHybridList<VideoListItem>({
    enabled: true,
    key: "new-releases",
    endpoint: "/v1/videos",
    baseQuery: BASE_QUERY,
    pageSize: 24,
    maxLimit: 200,
    extractItems: extractVideoItems,
  });

  const empty = useMemo(
    () => !list.loading && !list.error && list.items.length === 0,
    [list.error, list.items.length, list.loading],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">New releases</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Published in the last 7 days.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Browse
          </Link>
          <Link
            href="/?sort=views"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Trending
          </Link>
        </div>
      </div>

      {list.loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className={cx("h-44", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <div className={cx(ui.banner.base, ui.banner.error)}>
          <div className="font-medium">New releases unavailable</div>
          <div className="mt-1 text-muted-foreground">{list.error}</div>
        </div>
      ) : empty ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">No new releases</div>
          <div className="mt-1 text-sm text-muted-foreground">
            There are no videos published in the last 7 days.
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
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

