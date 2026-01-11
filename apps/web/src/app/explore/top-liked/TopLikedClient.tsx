"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useHybridList } from "@/lib/hybridList";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type DaysWindow = 1 | 7 | 30 | 365;

function normalizeDays(raw: string | null): DaysWindow {
  const n = raw == null ? NaN : Number(raw);
  if (n === 1 || n === 7 || n === 30 || n === 365) return n;
  return 30;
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

export default function TopLikedClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const publishedWithinDays = normalizeDays(searchParams.get("publishedWithinDays"));

  const baseQuery = useMemo(
    () => `sort=likes&publishedWithinDays=${encodeURIComponent(String(publishedWithinDays))}`,
    [publishedWithinDays],
  );

  const list = useHybridList<VideoListItem>({
    enabled: true,
    key: `top-liked:${publishedWithinDays}`,
    endpoint: "/v1/videos",
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    extractItems: extractVideoItems,
  });

  const onChangeDays = useCallback(
    (next: DaysWindow) => {
      router.replace(
        `/explore/top-liked${buildQueryString({ publishedWithinDays: String(next) })}`,
      );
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
          <h1 className="text-2xl font-semibold tracking-tight">Top liked</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Most liked published videos in the selected window.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={String(publishedWithinDays)}
            className={cx(ui.control.base, "w-auto")}
            aria-label="Time window"
            onChange={(e) => onChangeDays(normalizeDays(e.target.value))}
          >
            <option value="1">Last 24h</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="365">Last year</option>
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
          <div className="font-medium">Top liked unavailable</div>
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

