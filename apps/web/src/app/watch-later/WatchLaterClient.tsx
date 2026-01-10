"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { useHybridList } from "@/lib/hybridList";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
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

export default function WatchLaterClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const q = (searchParams.get("q") ?? "").trim();
  const watchLaterPath = useMemo(
    () => `/watch-later${buildQueryString({ q: q ? q : null })}`,
    [q],
  );

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    if (token) return;
    router.replace(loginHref(watchLaterPath));
  }, [router, token, watchLaterPath]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref(watchLaterPath));
  }, [router, watchLaterPath]);

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    return params.toString();
  }, [q]);

  const list = useHybridList<VideoListItem>({
    enabled: Boolean(authHeader),
    key: `watch-later:${q}:${Boolean(authHeader)}`,
    endpoint: "/v1/me/watch-later",
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized,
    extractItems: extractVideoItems,
    notFoundMessage: "Watch later isn’t available yet.",
  });

  const [removedById, setRemovedById] = useState<Record<string, boolean>>({});
  const [removeBusyById, setRemoveBusyById] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setRemovedById({});
    setRemoveBusyById({});
  }, [q]);

  const visibleItems = useMemo(
    () => list.items.filter((it) => !removedById[it.videoId]),
    [list.items, removedById],
  );

  const onSubmitSearch = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const next = (e.currentTarget.elements.namedItem("q") as HTMLInputElement | null)?.value ?? "";
      router.replace(`/watch-later${buildQueryString({ q: next.trim() ? next.trim() : null })}`);
    },
    [router],
  );

  const onRemove = useCallback(
    async (videoId: string) => {
      if (!authHeader) return;
      if (removeBusyById[videoId]) return;

      setRemoveBusyById((prev) => ({ ...prev, [videoId]: true }));
      try {
        const res = await fetch(apiPath(`/v1/me/watch-later/${encodeURIComponent(videoId)}`), {
          method: "DELETE",
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }
        if (!res.ok) throw new Error(`Remove failed: ${res.status}`);

        setRemovedById((prev) => ({ ...prev, [videoId]: true }));
        toast({ variant: "info", title: "Removed from Watch later." });
      } catch (e) {
        toast({
          variant: "error",
          title: "Remove failed.",
          description: (e as Error).message || "Request failed",
        });
      } finally {
        setRemoveBusyById((prev) => {
          const next = { ...prev };
          delete next[videoId];
          return next;
        });
      }
    },
    [authHeader, onUnauthorized, removeBusyById, toast],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Watch later</h1>
          <p className="mt-1 text-sm text-muted-foreground">Videos you saved for later.</p>
        </div>
	        <div className="flex flex-wrap gap-2">
	          <Link href="/" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
	            Browse
	          </Link>
	          <Link href="/library" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
	            Library
	          </Link>
	        </div>
	      </div>

      <form onSubmit={onSubmitSearch} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search Watch later"
          className={cx(ui.control.base, "h-11 w-full sm:w-80")}
          aria-label="Search watch later"
        />
        <div className="flex gap-2">
          <button type="submit" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
            Search
          </button>
          {q ? (
            <button
              type="button"
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              onClick={() => router.replace("/watch-later")}
            >
              Clear
            </button>
          ) : null}
        </div>
      </form>

      {list.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className={cx("h-56", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState title="Couldn’t load Watch later" message={list.error} />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title={q ? "No matches" : "Nothing saved yet"}
          description={
            q
              ? "Try a different search."
              : "Save videos to Watch later from the Watch page or any video card."
          }
          actions={
            <Link href="/" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
              Browse videos
            </Link>
          }
        />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {visibleItems.map((v) => (
              <div key={v.videoId} className="space-y-2">
                <VideoCard video={v} href={`/watch/${encodeURIComponent(v.videoId)}`} showStatus={false} />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void onRemove(v.videoId)}
                    disabled={Boolean(removeBusyById[v.videoId])}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    {removeBusyById[v.videoId] ? "Removing…" : "Remove"}
                  </button>
                </div>
              </div>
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
