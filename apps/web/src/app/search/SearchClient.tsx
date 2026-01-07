"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { apiPath } from "@/lib/apiBasePath";
import { extractVideoItems } from "@/lib/videoModels";

const PAGE_SIZE = 24;
const MAX_LIMIT = 100;

export default function SearchClient({ initialQuery }: { initialQuery: string }) {
  const router = useRouter();

  const q = initialQuery.trim();

  const [input, setInput] = useState(q);
  const [page, setPage] = useState(1);

  const limit = Math.min(PAGE_SIZE * page, MAX_LIMIT);

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<ReturnType<typeof extractVideoItems>>([]);

  useEffect(() => {
    setInput(q);
    setPage(1);
  }, [q]);

  useEffect(() => {
    if (!q) {
      setItems([]);
      setError(null);
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    const ac = new AbortController();
    (async () => {
      try {
        if (page === 1) {
          setLoading(true);
        } else {
          setLoadingMore(true);
        }
        setError(null);
        const url = apiPath(
          `/v1/videos?q=${encodeURIComponent(q)}&limit=${encodeURIComponent(
            String(limit),
          )}`,
        );
        const res = await fetch(url, {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });
        if (!res.ok) throw new Error(`Search failed: ${res.status}`);
        setItems(extractVideoItems((await res.json()) as unknown));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Search failed");
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    })();

    return () => ac.abort();
  }, [limit, page, q]);

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const nextQ = input.trim();
      setPage(1);
      if (!nextQ) {
        router.push("/search");
        return;
      }
      router.push(`/search?q=${encodeURIComponent(nextQ)}`);
    },
    [input, router],
  );

  const content = useMemo(() => {
    if (!q) {
      return (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Search videos</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Enter a keyword to search published videos by title or description.
          </div>
        </div>
      );
    }

    if (loading) {
      return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-56 animate-pulse rounded-2xl border border-border bg-muted"
            />
          ))}
        </div>
      );
    }

    if (error) {
      return (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
          <div className="text-sm font-medium">Couldn’t search</div>
          <div className="mt-1 text-sm text-muted-foreground">{error}</div>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => location.reload()}
              className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Reload
            </button>
            <Link
              href="/"
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Back
            </Link>
          </div>
        </div>
      );
    }

    if (items.length === 0) {
      return (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">No results</div>
          <div className="mt-1 text-sm text-muted-foreground">
            No published videos matched <span className="text-foreground">{q}</span>.
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              href="/"
              className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Back to Browse
            </Link>
            <button
              type="button"
              onClick={() => router.push("/search")}
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Clear search
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {items.map((v) => (
            <VideoCard
              key={v.videoId}
              video={v}
              href={`/watch/${encodeURIComponent(v.videoId)}`}
              showStatus={false}
            />
          ))}
        </div>

        {items.length === limit && limit < MAX_LIMIT ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setPage((p) => p + 1)}
              disabled={loadingMore}
              className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          </div>
        ) : null}
      </div>
    );
  }, [error, items, limit, loading, loadingMore, q, router]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Search</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Published videos only. Shareable URL via <code className="text-foreground">q</code>.
          </p>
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
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Search by title or description…"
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
    </div>
  );
}
