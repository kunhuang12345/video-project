"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useHybridList } from "@/lib/hybridList";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type UploadedWindow = "today" | "week" | "month" | "year";

function normalizeUploaded(raw: string | null): UploadedWindow {
  if (raw === "today" || raw === "week" || raw === "month" || raw === "year") return raw;
  return "week";
}

function buildQueryString(params: Record<string, string | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (!v) continue;
    sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export default function TrendingClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const uploaded = normalizeUploaded(searchParams.get("uploaded"));

  const baseQuery = useMemo(() => `sort=views&uploaded=${encodeURIComponent(uploaded)}`, [uploaded]);

  const list = useHybridList<VideoListItem>({
    enabled: true,
    key: `trending:${uploaded}`,
    endpoint: "/v1/videos",
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    extractItems: extractVideoItems,
  });

  const onChangeUploaded = useCallback(
    (next: UploadedWindow) => {
      router.replace(`/explore/trending${buildQueryString({ uploaded: next })}`);
    },
    [router],
  );

  const empty = useMemo(
    () => !list.loading && !list.error && list.items.length === 0,
    [list.error, list.items.length, list.loading],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Trending</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Most viewed published videos in the selected window.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={uploaded}
            className={cx(ui.control.base, "w-auto")}
            aria-label="Time window"
            onChange={(e) => onChangeUploaded(normalizeUploaded(e.target.value))}
          >
            <option value="today">Today</option>
            <option value="week">This week</option>
            <option value="month">This month</option>
            <option value="year">This year</option>
          </select>
          <Link href="/explore" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Explore
          </Link>
          <Link href="/" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Browse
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
          <div className="font-medium">Trending unavailable</div>
          <div className="mt-1 text-muted-foreground">{list.error}</div>
        </div>
      ) : empty ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">No results</div>
          <div className="mt-1 text-sm text-muted-foreground">
            There are no published videos in this window.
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

