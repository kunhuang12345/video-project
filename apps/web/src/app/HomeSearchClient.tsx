"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";

import GroupCard from "@/app/_components/GroupCard";
import VideoCard from "@/app/_components/VideoCard";
import { extractGroupItems, type GroupListItem } from "@/lib/groupModels";
import { useHybridList } from "@/lib/hybridList";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type ViewMode = "videos" | "groups";

const PAGE_SIZE = 24;
const MAX_LIMIT = 100;

function buildQueryString(params: Record<string, string | null | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (!v) continue;
    sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}


export default function HomeSearchClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const q = (searchParams.get("q") ?? "").trim();
  const viewParam = (searchParams.get("view") ?? "videos").toLowerCase();
  const view: ViewMode = viewParam === "groups" ? "groups" : "videos";

  const inputRef = useRef<HTMLInputElement | null>(null);

  const setUrlState = useCallback(
    (next: { q: string; view: ViewMode }) => {
      router.push(
        `/${buildQueryString({
          q: next.q.trim() ? next.q.trim() : null,
          view: next.view !== "videos" ? next.view : null,
        })}`,
      );
    },
    [router],
  );

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setUrlState({ q: inputRef.current?.value ?? q, view });
    },
    [q, setUrlState, view],
  );

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    return params.toString();
  }, [q]);

  const videoList = useHybridList<VideoListItem>({
    enabled: view === "videos",
    key: `videos:${q}`,
    endpoint: "/v1/videos",
    baseQuery,
    pageSize: PAGE_SIZE,
    maxLimit: MAX_LIMIT,
    extractItems: extractVideoItems,
  });

  const groupList = useHybridList<GroupListItem>({
    enabled: view === "groups",
    key: `groups:${q}`,
    endpoint: "/v1/groups",
    baseQuery,
    pageSize: PAGE_SIZE,
    maxLimit: MAX_LIMIT,
    notFoundMessage: "Groups aren’t available yet.",
    extractItems: extractGroupItems,
  });

  const active = view === "videos" ? videoList : groupList;
  const hasMore = active.hasMore;
  const loading = active.loading;
  const loadingMore = active.loadingMore;
  const loadMore = active.loadMore;
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasMore || loading || loadingMore) return;
    const el = sentinelRef.current;
    if (!el) return;

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          loadMore();
        }
      },
      { rootMargin: "600px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [
    hasMore,
    loading,
    loadingMore,
    loadMore,
  ]);

  const header = useMemo(() => {
    if (view === "videos") return q ? "Search videos" : "Browse videos";
    return q ? "Search groups" : "Browse groups";
  }, [q, view]);

  const helper = useMemo(() => {
    if (view === "videos") {
      return q
        ? "Published videos only. Shareable URL via q + view."
        : "Published videos only. Uploads are unlisted until an admin publishes them.";
    }
    return "Groups are curated collections of published videos.";
  }, [q, view]);

  const content = useMemo(() => {
    if (active.loading) {
      return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl border border-border bg-muted"
            />
          ))}
        </div>
      );
    }

    if (active.error) {
      return (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
          <div className="text-sm font-medium">Couldn’t load</div>
          <div className="mt-1 text-sm text-muted-foreground">{active.error}</div>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => location.reload()}
              className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Reload
            </button>
            <Link
              href="/upload"
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Upload
            </Link>
          </div>
        </div>
      );
    }

    if (view === "videos") {
      const items = videoList.items;
      if (!q && items.length === 0) {
        return (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">No published videos yet</div>
            <div className="mt-1 text-sm text-muted-foreground">
              Uploads are unlisted by default and won’t appear here until an admin
              publishes them. You’ll still get a watch link immediately after
              upload.
            </div>
            <div className="mt-5">
              <Link
                href="/upload"
                className="inline-flex items-center rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Upload an MP4
              </Link>
            </div>
          </div>
        );
      }
      if (q && items.length === 0) {
        return (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">No results</div>
            <div className="mt-1 text-sm text-muted-foreground">
              No published videos matched <span className="text-foreground">{q}</span>.
            </div>
          </div>
        );
      }
      return (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((v) => (
              <VideoCard
                key={v.videoId}
                video={v}
                href={`/watch/${encodeURIComponent(v.videoId)}`}
                showStatus={false}
              />
            ))}
          </div>

          {active.hasMore ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={active.loadMore}
                disabled={active.loadingMore}
                className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                {active.loadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          ) : null}
        </div>
      );
    }

    const items = groupList.items;
    if (items.length === 0) {
      return (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">
            {q ? "No group results" : "No groups yet"}
          </div>
          <div className="mt-1 text-sm text-muted-foreground">
            {q
              ? "Try a different keyword."
              : "Groups will appear here once the API is available and groups have published videos."}
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((g) => (
            <GroupCard
              key={g.groupId}
              group={g}
              href={`/groups/${encodeURIComponent(g.groupId)}`}
            />
          ))}
        </div>

        {active.hasMore ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={active.loadMore}
              disabled={active.loadingMore}
              className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              {active.loadingMore ? "Loading…" : "Load more"}
            </button>
          </div>
        ) : null}
      </div>
    );
  }, [active, groupList.items, q, videoList.items, view]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{header}</h1>
            <div className="inline-flex rounded-xl border border-border bg-surface p-1 text-sm">
              {(["videos", "groups"] as const).map((mode) => {
                const isActive = view === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setUrlState({ q: inputRef.current?.value ?? q, view: mode })}
                    className={[
                      "rounded-lg px-3 py-2 text-sm font-medium transition",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isActive
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    ].join(" ")}
                    aria-pressed={isActive}
                  >
                    {mode === "videos" ? "Videos" : "Groups"}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-sm text-muted-foreground">{helper}</p>
        </div>
        <Link
          href="/upload"
          className="inline-flex items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Upload MP4
        </Link>
      </div>

      <form onSubmit={onSubmit} className="flex gap-2">
        <input
          key={`${view}:${q}`}
          defaultValue={q}
          ref={inputRef}
          placeholder={view === "videos" ? "Search videos…" : "Search groups…"}
          className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <button
          type="submit"
          className="shrink-0 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Search
        </button>
      </form>

      {content}
      <div ref={sentinelRef} className="h-px" aria-hidden="true" />
    </div>
  );
}
