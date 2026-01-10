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

export default function LikedClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const q = (searchParams.get("q") ?? "").trim();
  const likedPath = useMemo(
    () => `/liked${buildQueryString({ q: q ? q : null })}`,
    [q],
  );

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    if (token) return;
    router.replace(loginHref(likedPath));
  }, [likedPath, router, token]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref(likedPath));
  }, [likedPath, router]);

  const list = useHybridList<VideoListItem>({
    enabled: Boolean(authHeader),
    key: `likes:${Boolean(authHeader)}`,
    endpoint: "/v1/me/likes",
    baseQuery: "",
    pageSize: 24,
    maxLimit: 200,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized,
    extractItems: extractVideoItems,
    notFoundMessage: "Likes aren’t available yet.",
  });

  const [unlikedById, setUnlikedById] = useState<Record<string, boolean>>({});
  const [unlikeBusyById, setUnlikeBusyById] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setUnlikedById({});
    setUnlikeBusyById({});
  }, [q]);

  const visibleItems = useMemo(() => {
    const base = list.items.filter((it) => !unlikedById[it.videoId]);
    if (!q) return base;
    const needle = q.toLowerCase();
    return base.filter((v) => v.title.toLowerCase().includes(needle));
  }, [list.items, q, unlikedById]);

  const onSubmitSearch = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const next = (e.currentTarget.elements.namedItem("q") as HTMLInputElement | null)?.value ?? "";
      router.replace(`/liked${buildQueryString({ q: next.trim() ? next.trim() : null })}`);
    },
    [router],
  );

  const onUnlike = useCallback(
    async (videoId: string) => {
      if (!authHeader) return;
      if (unlikeBusyById[videoId]) return;

      setUnlikeBusyById((prev) => ({ ...prev, [videoId]: true }));
      try {
        const res = await fetch(apiPath(`/v1/me/likes/${encodeURIComponent(videoId)}`), {
          method: "DELETE",
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }
        if (res.status === 404) throw new Error("NOT_FOUND");
        if (!res.ok) throw new Error(`Request failed: ${res.status}`);

        setUnlikedById((prev) => ({ ...prev, [videoId]: true }));
        toast({ variant: "info", title: "Unliked." });
      } catch (e) {
        const msg = (e as Error).message;
        toast({
          variant: "error",
          title: "Unlike failed.",
          description: msg === "NOT_FOUND" ? "This video isn’t available." : msg || "Request failed",
        });
      } finally {
        setUnlikeBusyById((prev) => {
          const next = { ...prev };
          delete next[videoId];
          return next;
        });
      }
    },
    [authHeader, onUnauthorized, toast, unlikeBusyById],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Liked videos</h1>
          <p className="mt-1 text-sm text-muted-foreground">Videos you’ve liked.</p>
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
          placeholder="Filter by title"
          className={cx(ui.control.base, "h-11 w-full sm:w-80")}
          aria-label="Filter liked videos"
        />
        <div className="flex gap-2">
          <button type="submit" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Apply
          </button>
          {q ? (
            <button
              type="button"
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              onClick={() => router.replace("/liked")}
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
        <ErrorState title="Couldn’t load Likes" message={list.error} />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title={q ? "No matches" : "No likes yet"}
          description={q ? "Try a different filter." : "Like videos to save them here."}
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
                    onClick={() => void onUnlike(v.videoId)}
                    disabled={Boolean(unlikeBusyById[v.videoId])}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    {unlikeBusyById[v.videoId] ? "Unliking…" : "Unlike"}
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
