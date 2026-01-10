"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import {
  clearSavedSearches,
  removeSavedSearch,
  saveSearch,
  useSavedSearches,
} from "@/lib/savedSearches";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import { extractVideoItems } from "@/lib/videoModels";

const PAGE_SIZE = 24;
const MAX_LIMIT = 100;

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function buildSearchHref(params: { q: string; unwatched: boolean }): string {
  const sp = new URLSearchParams();
  if (params.q.trim()) sp.set("q", params.q.trim());
  if (params.unwatched) sp.set("unwatched", "1");
  const qs = sp.toString();
  return qs ? `/search?${qs}` : "/search";
}

export default function SearchClient({
  initialQuery,
  initialUnwatched,
}: {
  initialQuery: string;
  initialUnwatched: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();

  const q = initialQuery.trim();
  const unwatched = initialUnwatched;

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    queueMicrotask(() => {
      setToken(getStoredAuthToken());
    });
  }, []);

  const [input, setInput] = useState(q);
  const [page, setPage] = useState(1);

  const limit = Math.min(PAGE_SIZE * page, MAX_LIMIT);

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<ReturnType<typeof extractVideoItems>>([]);

  const savedSearches = useSavedSearches();
  const currentHref = useMemo(() => buildSearchHref({ q, unwatched }), [q, unwatched]);
  const currentSaved = useMemo(
    () => savedSearches.some((it) => it.href === currentHref),
    [currentHref, savedSearches],
  );

  useEffect(() => {
    setInput(q);
    setPage(1);
  }, [q, unwatched]);

  useEffect(() => {
    if (!q) {
      setItems([]);
      setError(null);
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    if (unwatched && !authHeader) {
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
        const params = new URLSearchParams();
        params.set("q", q);
        params.set("limit", String(limit));
        if (unwatched) params.set("unwatched", "1");
        const url = apiPath(`/v1/videos?${params.toString()}`);
        const res = await fetch(url, {
          signal: ac.signal,
          headers: { accept: "application/json", ...(authHeader ? { Authorization: authHeader } : {}) },
        });
        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          throw new Error("UNAUTHORIZED");
        }
        if (!res.ok) throw new Error(`Search failed: ${res.status}`);
        setItems(extractVideoItems((await res.json()) as unknown));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          const msg = (e as Error).message || "Search failed";
          setError(msg === "UNAUTHORIZED" ? "Log in to filter unwatched videos." : msg);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, limit, page, q, unwatched]);

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const nextQ = input.trim();
      setPage(1);
      if (!nextQ) {
        router.push("/search");
        return;
      }
      router.push(buildSearchHref({ q: nextQ, unwatched }));
    },
    [input, router, unwatched],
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

    if (unwatched && !authHeader) {
      return (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Log in to filter unwatched</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Unwatched-only search requires an account.
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              href={loginHref(currentHref)}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Log in
            </Link>
            <button
              type="button"
              onClick={() => router.push(buildSearchHref({ q, unwatched: false }))}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Show all
            </button>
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
          <div className="text-sm font-medium">{unwatched ? "No unwatched results" : "No results"}</div>
          <div className="mt-1 text-sm text-muted-foreground">
            {unwatched ? (
              <>
                No unwatched videos matched <span className="text-foreground">{q}</span>.
              </>
            ) : (
              <>
                No published videos matched <span className="text-foreground">{q}</span>.
              </>
            )}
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
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={unwatched}
              onChange={(e) => {
                if (e.target.checked && !authHeader) {
                  router.push(loginHref(buildSearchHref({ q, unwatched: true })));
                  return;
                }
                router.push(buildSearchHref({ q, unwatched: e.target.checked }));
              }}
              className={ui.control.checkbox}
            />
            <span className="text-muted-foreground">Unwatched only</span>
          </label>
        </div>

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
  }, [authHeader, currentHref, error, items, limit, loading, loadingMore, q, router, unwatched]);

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

      <div className="rounded-2xl border border-border bg-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="text-sm font-medium">Saved searches (this device)</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Saves the current search URL so you can re-run it later.
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                if (!q) {
                  toast({ variant: "error", title: "Enter a query first." });
                  return;
                }
                if (currentSaved) {
                  removeSavedSearch(currentHref);
                  toast({ variant: "info", title: "Removed saved search." });
                  return;
                }
                saveSearch({ href: currentHref, label: q });
                toast({ variant: "success", title: "Saved search." });
              }}
              className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {currentSaved ? "Saved ✓" : "Save search"}
            </button>
            <button
              type="button"
              onClick={() => {
                clearSavedSearches();
                toast({ variant: "info", title: "Cleared saved searches." });
              }}
              disabled={savedSearches.length === 0}
              className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              Clear all
            </button>
          </div>
        </div>

        {savedSearches.length === 0 ? (
          <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
            No saved searches yet.
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {savedSearches.map((it) => (
              <div
                key={it.href}
                className="flex flex-col gap-2 rounded-xl border border-border bg-surface-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <Link
                  href={it.href}
                  className="min-w-0 text-sm font-medium text-foreground underline underline-offset-4 hover:text-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {it.label || it.href}
                </Link>
                <div className="flex shrink-0 gap-2">
                  <Link
                    href={it.href}
                    className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Run
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      removeSavedSearch(it.href);
                      toast({ variant: "info", title: "Removed saved search." });
                    }}
                    className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {content}
    </div>
  );
}
