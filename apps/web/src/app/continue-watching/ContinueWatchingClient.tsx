"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { useHybridList } from "@/lib/hybridList";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import type { VideoListItem } from "@/lib/videoModels";

type ContinueWatchingApiItem = VideoListItem & {
  positionSeconds?: unknown;
  durationSeconds?: unknown;
  updatedAt?: unknown;
};

type ContinueWatchingItem = VideoListItem & {
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: string;
};

function normalizeContinueWatchingItems(data: unknown): ContinueWatchingItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const items = Array.isArray(raw.items) ? raw.items : [];
  return items.flatMap((it): ContinueWatchingItem[] => {
    if (!it || typeof it !== "object") return [];
    const obj = it as ContinueWatchingApiItem;
    if (typeof obj.videoId !== "string" || !obj.videoId.trim()) return [];

    const positionRaw =
      typeof obj.positionSeconds === "number"
        ? obj.positionSeconds
        : Number(obj.positionSeconds);
    const durationRaw =
      typeof obj.durationSeconds === "number"
        ? obj.durationSeconds
        : Number(obj.durationSeconds);

    const positionSeconds =
      Number.isFinite(positionRaw) && positionRaw >= 0 ? Math.floor(positionRaw) : null;
    const durationSeconds =
      Number.isFinite(durationRaw) && durationRaw > 0 ? Math.floor(durationRaw) : null;
    const updatedAt = typeof obj.updatedAt === "string" ? obj.updatedAt : null;

    if (positionSeconds === null || durationSeconds === null || !updatedAt) return [];
    return [{ ...(obj as VideoListItem), positionSeconds, durationSeconds, updatedAt }];
  });
}

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const rounded = Math.floor(seconds);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function ContinueWatchingClient() {
  const router = useRouter();
  const { toast } = useToast();

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    if (token) return;
    router.replace(loginHref("/continue-watching"));
  }, [router, token]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref("/continue-watching"));
  }, [router]);

  const list = useHybridList<ContinueWatchingItem>({
    enabled: Boolean(authHeader),
    key: `continue-watching:${Boolean(authHeader)}`,
    endpoint: "/v1/me/continue-watching",
    baseQuery: "",
    pageSize: 24,
    maxLimit: 200,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized,
    extractItems: normalizeContinueWatchingItems,
    notFoundMessage: "Continue watching isn’t available yet.",
  });

  const [removedById, setRemovedById] = useState<Record<string, boolean>>({});
  const [clearBusyById, setClearBusyById] = useState<Record<string, boolean>>({});

  const visibleItems = useMemo(
    () => list.items.filter((it) => !removedById[it.videoId]),
    [list.items, removedById],
  );

  const onClearProgress = useCallback(
    async (videoId: string) => {
      if (!authHeader) return;
      if (clearBusyById[videoId]) return;

      setClearBusyById((prev) => ({ ...prev, [videoId]: true }));
      try {
        const res = await fetch(apiPath(`/v1/me/watch-progress/${encodeURIComponent(videoId)}`), {
          method: "DELETE",
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }
        if (res.status === 404) throw new Error("NOT_AVAILABLE");
        if (!res.ok) throw new Error(`Request failed: ${res.status}`);

        setRemovedById((prev) => ({ ...prev, [videoId]: true }));
        toast({ variant: "info", title: "Removed from Continue watching." });
      } catch (e) {
        const msg = (e as Error).message;
        toast({
          variant: "error",
          title: "Update failed.",
          description: msg === "NOT_AVAILABLE" ? "Continue watching isn’t available yet." : msg,
        });
      } finally {
        setClearBusyById((prev) => {
          const next = { ...prev };
          delete next[videoId];
          return next;
        });
      }
    },
    [authHeader, clearBusyById, onUnauthorized, toast],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Continue watching</h1>
          <p className="mt-1 text-sm text-muted-foreground">Pick up where you left off.</p>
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

      {list.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className={cx("h-56", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState title="Couldn’t load Continue watching" message={list.error} />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title="Nothing to resume"
          description="Watch some videos and your progress will show up here."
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
                <VideoCard
                  video={v}
                  href={`/watch/${encodeURIComponent(v.videoId)}`}
                  showStatus={false}
                  progress={{
                    positionSeconds: v.positionSeconds,
                    durationSeconds: v.durationSeconds,
                  }}
                />
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>Resume at {formatSeconds(v.positionSeconds)}</span>
                  <button
                    type="button"
                    onClick={() => void onClearProgress(v.videoId)}
                    disabled={Boolean(clearBusyById[v.videoId])}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    {clearBusyById[v.videoId] ? "Clearing…" : "Remove"}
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
