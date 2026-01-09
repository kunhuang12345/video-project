"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useMemo, useRef } from "react";

import VideoCard from "@/app/_components/VideoCard";
import VideoSortToggle from "@/app/_components/VideoSortToggle";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useHybridList } from "@/lib/hybridList";
import { parseVideoSort, sortToParam, type VideoSort } from "@/lib/p5Discoverability";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

function buildQueryString(params: Record<string, string | null | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (!v) continue;
    sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export default function TagClient({ tag }: { tag: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const q = (searchParams.get("q") ?? "").trim();
  const sort: VideoSort = useMemo(
    () => parseVideoSort(searchParams.get("sort")),
    [searchParams],
  );

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    const sortParam = sortToParam(sort);
    if (sortParam) params.set("sort", sortParam);
    return params.toString();
  }, [q, sort]);

  const list = useHybridList<VideoListItem>({
    enabled: true,
    key: `tag:${tag}:${q}:${sort}`,
    endpoint: `/v1/tags/${encodeURIComponent(tag)}`,
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    notFoundMessage: "Tag not found (or has no published videos).",
    extractItems: extractVideoItems,
  });

  const inputRef = useRef<HTMLInputElement | null>(null);

  const onApplyQ = useCallback(
    (nextQ: string, nextSort: VideoSort = sort) => {
      const trimmed = nextQ.trim();
      router.replace(
        `/tags/${encodeURIComponent(tag)}${buildQueryString({
          q: trimmed ? trimmed : null,
          sort: sortToParam(nextSort),
        })}`,
      );
    },
    [router, sort, tag],
  );

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      onApplyQ(inputRef.current?.value ?? "");
    },
    [onApplyQ],
  );

  const onChangeSort = useCallback(
    (next: VideoSort) => onApplyQ(q, next),
    [onApplyQ, q],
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
          <VideoSortToggle sort={sort} onChange={onChangeSort} />
          <Link
            href="/"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Back to Browse
          </Link>
        </div>
      </div>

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
