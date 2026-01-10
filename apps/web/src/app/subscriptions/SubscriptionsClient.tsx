"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useHybridList } from "@/lib/hybridList";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

export default function SubscriptionsClient() {
  const router = useRouter();

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    if (!token) {
      router.replace(loginHref("/subscriptions"));
      return;
    }
  }, [router, token]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref("/subscriptions"));
  }, [router]);

  const listHeaders = useMemo(
    () => (authHeader ? { Authorization: authHeader } : undefined),
    [authHeader],
  );

  const list = useHybridList<VideoListItem>({
    enabled: Boolean(authHeader),
    key: `subscriptions:${Boolean(authHeader)}`,
    endpoint: "/v1/me/subscriptions",
    baseQuery: "",
    pageSize: 24,
    maxLimit: 200,
    headers: listHeaders,
    onUnauthorized,
    extractItems: extractVideoItems,
    notFoundMessage: "Subscriptions aren’t available yet.",
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Subscriptions</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            New videos from creators you follow.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/creators"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Find creators
          </Link>
          <Link
            href="/"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Back to Browse
          </Link>
        </div>
      </div>

      {list.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className={cx("h-56", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <div className={cx(ui.banner.base, ui.banner.error)}>
          <div className="font-medium">Couldn’t load subscriptions</div>
          <div className="mt-1 text-muted-foreground">{list.error}</div>
        </div>
      ) : list.items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">No subscriptions yet</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Follow creators to see their uploads here.
          </div>
          <div className="mt-5">
            <Link
              href="/creators"
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Browse creators
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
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
