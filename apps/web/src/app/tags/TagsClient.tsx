"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useMemo, useRef } from "react";

import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useHybridList } from "@/lib/hybridList";
import { extractTagItems, type TagListItem } from "@/lib/tagModels";

type TagSort = "popular" | "az";

function buildQueryString(params: Record<string, string | null | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (!v) continue;
    sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

function parseTagSort(raw: string | null | undefined): TagSort {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "az" ? "az" : "popular";
}

export default function TagsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const q = (searchParams.get("q") ?? "").trim();
  const sort: TagSort = useMemo(() => parseTagSort(searchParams.get("sort")), [searchParams]);
  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (sort !== "popular") params.set("sort", sort);
    return params.toString();
  }, [q, sort]);

  const list = useHybridList<TagListItem>({
    enabled: true,
    key: `tags:${q}:${sort}`,
    endpoint: "/v1/tags",
    baseQuery,
    pageSize: 60,
    maxLimit: 300,
    notFoundMessage: "Tags are not available yet.",
    extractItems: extractTagItems,
  });

  const inputRef = useRef<HTMLInputElement | null>(null);

  const applyQ = useCallback(
    (nextQ: string, nextSort: TagSort) => {
      const trimmed = nextQ.trim();
      router.replace(
        `/tags${buildQueryString({
          q: trimmed ? trimmed : null,
          sort: nextSort !== "popular" ? nextSort : null,
        })}`,
      );
    },
    [router],
  );

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      applyQ(inputRef.current?.value ?? "", sort);
    },
    [applyQ, sort],
  );

  const items = list.items;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Tags</h1>
          <p className="text-sm text-muted-foreground">
            Browse popular tags to discover published videos.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-surface p-1 text-sm">
            {[
              { key: "popular" as const, label: "Popular" },
              { key: "az" as const, label: "A–Z" },
            ].map((opt) => {
              const active = sort === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => applyQ(q, opt.key)}
                  className={
                    active
                      ? cx(
                          ui.button.base,
                          ui.button.secondary,
                          ui.button.sm,
                          "bg-background shadow-sm",
                        )
                      : cx(ui.button.base, ui.button.ghost, ui.button.sm)
                  }
                  aria-pressed={active}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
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
          placeholder="Filter tags…"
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
            onClick={() => applyQ("", sort)}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Clear
          </button>
        ) : null}
      </form>

      {list.loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className={cx("h-16", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState title="Couldn’t load tags" message={list.error} />
      ) : items.length === 0 ? (
        <EmptyState
          title={q ? "No matches" : "No tags yet"}
          description={q ? `No tags matched “${q}”.` : "Publish tagged videos to populate this list."}
        />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {items.map((it) => (
              <Link
                key={it.tag}
                href={`/tags/${encodeURIComponent(it.tag)}`}
                className={[
                  "flex items-center justify-between gap-4 rounded-2xl border border-border bg-surface px-4 py-3 transition",
                  "hover:border-muted-foreground/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                ].join(" ")}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">#{it.tag}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {it.publishedVideoCount} published video
                    {it.publishedVideoCount === 1 ? "" : "s"}
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">Open →</span>
              </Link>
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
