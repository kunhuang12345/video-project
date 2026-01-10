"use client";

import Link from "next/link";
import { useMemo } from "react";

import UserAvatar from "@/app/_components/UserAvatar";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useHybridList } from "@/lib/hybridList";
import { formatViewCount } from "@/lib/p5Discoverability";

type CreatorItem = {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  followerCount?: number;
  publishedVideoCount?: number;
};

function extractCreators(data: unknown): CreatorItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const items = Array.isArray(raw.items) ? raw.items : [];

  return items.flatMap((it): CreatorItem[] => {
    if (!it || typeof it !== "object") return [];
    const obj = it as Record<string, unknown>;
    const userId = typeof obj.userId === "string" ? obj.userId : "";
    const displayName = typeof obj.displayName === "string" ? obj.displayName.trim() : "";
    if (!userId || !displayName) return [];

    const avatarUrl = typeof obj.avatarUrl === "string" ? obj.avatarUrl : null;
    const followerCountRaw =
      typeof obj.followerCount === "number" ? obj.followerCount : Number(obj.followerCount);
    const publishedCountRaw =
      typeof obj.publishedVideoCount === "number"
        ? obj.publishedVideoCount
        : Number(obj.publishedVideoCount);

    return [
      {
        userId,
        displayName,
        avatarUrl,
        followerCount:
          Number.isFinite(followerCountRaw) && followerCountRaw >= 0
            ? Math.floor(followerCountRaw)
            : undefined,
        publishedVideoCount:
          Number.isFinite(publishedCountRaw) && publishedCountRaw >= 0
            ? Math.floor(publishedCountRaw)
            : undefined,
      },
    ];
  });
}

export default function CreatorsClient() {
  const list = useHybridList<CreatorItem>({
    enabled: true,
    key: "creators",
    endpoint: "/v1/creators",
    baseQuery: "",
    pageSize: 24,
    maxLimit: 200,
    extractItems: extractCreators,
    notFoundMessage: "Creators directory isn’t available yet.",
  });

  const subtitle = useMemo(() => {
    if (list.loading) return "Loading…";
    if (list.error) return list.error;
    return "Top creators by followers";
  }, [list.error, list.loading]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Creators</h1>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Back to Browse
          </Link>
        </div>
      </div>

      {list.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className={cx("h-24", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <div className={cx(ui.banner.base, ui.banner.error)}>
          <div className="font-medium">Couldn’t load creators</div>
          <div className="mt-1 text-muted-foreground">{list.error}</div>
        </div>
      ) : list.items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted-foreground">
          No creators yet.
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {list.items.map((c) => {
              const followerLabel =
                typeof c.followerCount === "number"
                  ? `${formatViewCount(c.followerCount) ?? c.followerCount} followers`
                  : "— followers";
              const videosLabel =
                typeof c.publishedVideoCount === "number"
                  ? `${c.publishedVideoCount} video${c.publishedVideoCount === 1 ? "" : "s"}`
                  : "— videos";

              return (
                <Link
                  key={c.userId}
                  href={`/channel/${encodeURIComponent(c.userId)}`}
                  className={cx(
                    "flex items-center gap-3 rounded-2xl border border-border bg-surface p-4 transition",
                    "hover:border-muted-foreground/40 hover:bg-surface-2",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  <UserAvatar
                    src={c.avatarUrl ?? null}
                    name={c.displayName}
                    alt={c.displayName}
                    size={40}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{c.displayName}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {followerLabel} • {videosLabel}
                    </div>
                  </div>
                </Link>
              );
            })}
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

