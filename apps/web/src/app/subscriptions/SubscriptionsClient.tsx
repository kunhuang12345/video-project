"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { useWatchHistory } from "@/lib/history";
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

type FollowingItem = {
  userId: string;
  displayName: string;
};

type NotificationsApiItem = {
  kind?: unknown;
  video?: unknown;
  createdAt?: unknown;
};

type UpdatesListItem = {
  kind: "new_video";
  video: VideoListItem;
  createdAt: string;
};

function normalizeUpdatesItems(data: unknown): UpdatesListItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const items = Array.isArray(raw.items) ? raw.items : [];
  return items.flatMap((it): UpdatesListItem[] => {
    if (!it || typeof it !== "object") return [];
    const obj = it as NotificationsApiItem;
    const kind = obj.kind === "new_video" ? "new_video" : null;
    if (!kind) return [];
    if (!obj.video || typeof obj.video !== "object") return [];
    const video = obj.video as VideoListItem;
    if (typeof video.videoId !== "string" || !video.videoId.trim()) return [];
    const createdAt = typeof obj.createdAt === "string" ? obj.createdAt : null;
    if (!createdAt) return [];
    return [{ kind, video, createdAt }];
  });
}

function normalizeFollowingItems(data: unknown): FollowingItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const items = Array.isArray(raw.items) ? raw.items : [];
  return items.flatMap((it): FollowingItem[] => {
    if (!it || typeof it !== "object") return [];
    const obj = it as Record<string, unknown>;
    const userId = typeof obj.userId === "string" ? obj.userId : null;
    if (!userId) return [];
    const displayName =
      typeof obj.displayName === "string" && obj.displayName.trim()
        ? obj.displayName.trim()
        : userId;
    return [{ userId, displayName }];
  });
}

export default function SubscriptionsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  const tab = (searchParams.get("tab") ?? "").toLowerCase() === "updates" ? "updates" : "feed";
  const unwatched = (searchParams.get("unwatched") ?? "") === "1";
  const creator = (searchParams.get("creator") ?? "").trim() || null;
  const subscriptionsPath = useMemo(
    () =>
      `/subscriptions${buildQueryString({
        tab: tab === "updates" ? "updates" : null,
        unwatched: unwatched ? "1" : null,
        creator: creator ? creator : null,
      })}`,
    [creator, tab, unwatched],
  );

  useEffect(() => {
    if (!token) {
      router.replace(loginHref(subscriptionsPath));
      return;
    }
  }, [router, subscriptionsPath, token]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref(subscriptionsPath));
  }, [router, subscriptionsPath]);

  const listHeaders = useMemo(
    () => (authHeader ? { Authorization: authHeader } : undefined),
    [authHeader],
  );

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (unwatched) params.set("unwatched", "1");
    if (creator) params.set("creatorUserId", creator);
    return params.toString();
  }, [creator, unwatched]);

  const [following, setFollowing] = useState<FollowingItem[]>([]);
  const [followingLoading, setFollowingLoading] = useState(false);
  const [followingError, setFollowingError] = useState<string | null>(null);

  useEffect(() => {
    if (!authHeader) return;

    const ac = new AbortController();
    (async () => {
      try {
        setFollowingLoading(true);
        setFollowingError(null);
        const res = await fetch(apiPath(`/v1/me/following?limit=200`), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }

        if (!res.ok) throw new Error(`Load failed: ${res.status}`);
        const data = (await res.json()) as unknown;
        setFollowing(normalizeFollowingItems(data));
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setFollowingError((e as Error).message || "Failed to load creators");
      } finally {
        setFollowingLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, onUnauthorized]);

  const list = useHybridList<VideoListItem>({
    enabled: Boolean(authHeader),
    key: `subscriptions:${Boolean(authHeader)}:${unwatched ? "unwatched" : "all"}:${creator ?? "all"}`,
    endpoint: "/v1/me/subscriptions",
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    headers: listHeaders,
    onUnauthorized,
    extractItems: extractVideoItems,
    notFoundMessage: "Subscriptions aren’t available yet.",
  });

  const history = useWatchHistory();
  const watchedIds = useMemo(() => new Set(history.map((it) => it.videoId)), [history]);

  const filteredItems = useMemo(() => {
    let items = list.items;
    if (creator) items = items.filter((v) => v.creatorUserId === creator);
    if (unwatched) items = items.filter((v) => !(v.watchedByMe === true || watchedIds.has(v.videoId)));
    return items;
  }, [creator, list.items, unwatched, watchedIds]);

  const [updatesReloadNonce, setUpdatesReloadNonce] = useState(0);
  const updatesList = useHybridList<UpdatesListItem>({
    enabled: Boolean(authHeader),
    key: `subscriptions-updates:${Boolean(authHeader)}:${updatesReloadNonce}`,
    endpoint: "/v1/me/notifications",
    baseQuery: "",
    pageSize: 24,
    maxLimit: 200,
    headers: listHeaders,
    onUnauthorized,
    extractItems: normalizeUpdatesItems,
    notFoundMessage: "Notifications aren’t available yet.",
  });

  const updatesFiltered = useMemo(() => {
    let items = updatesList.items;
    if (creator) items = items.filter((it) => it.video.creatorUserId === creator);
    return items;
  }, [creator, updatesList.items]);

  const updatesCreators = useMemo(() => {
    const ids = new Set<string>();
    for (const it of updatesList.items) {
      const id = (it.video.creatorUserId ?? "").trim();
      if (id) ids.add(id);
    }
    return ids;
  }, [updatesList.items]);

  const [markBusy, setMarkBusy] = useState(false);
  const onMarkAllSeen = useCallback(async () => {
    if (!authHeader) return;
    if (markBusy) return;

    setMarkBusy(true);
    try {
      const res = await fetch(apiPath("/v1/me/notifications/mark-all-seen"), {
        method: "POST",
        headers: { accept: "application/json", Authorization: authHeader },
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      if (res.status === 404) throw new Error("NOT_AVAILABLE");
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);

      setUpdatesReloadNonce((n) => n + 1);
      toast({ variant: "info", title: "Marked all seen." });
    } catch (e) {
      const msg = (e as Error).message;
      toast({
        variant: "error",
        title: "Update failed.",
        description: msg === "NOT_AVAILABLE" ? "Notifications aren’t available yet." : msg,
      });
    } finally {
      setMarkBusy(false);
    }
  }, [authHeader, markBusy, onUnauthorized, toast]);

  const setFilters = useCallback(
    (next: { tab?: "feed" | "updates"; unwatched: boolean; creator: string | null }) => {
      const nextTab = next.tab ?? tab;
      router.replace(
        `/subscriptions${buildQueryString({
          tab: nextTab === "updates" ? "updates" : null,
          unwatched: next.unwatched ? "1" : null,
          creator: next.creator ? next.creator : null,
        })}`,
      );
    },
    [router, tab],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Subscriptions</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tab === "updates"
              ? "Updates since you last checked (derived from Notifications)."
              : "New videos from creators you follow (filters persist in the URL)."}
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

      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex overflow-hidden rounded-xl border border-border bg-surface-2">
            <button
              type="button"
              onClick={() => setFilters({ tab: "feed", unwatched, creator })}
              className={cx(
                "px-3 py-2 text-sm font-medium",
                tab === "feed" ? "bg-surface text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Feed
            </button>
            <button
              type="button"
              onClick={() => setFilters({ tab: "updates", unwatched, creator })}
              className={cx(
                "px-3 py-2 text-sm font-medium",
                tab === "updates" ? "bg-surface text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Updates{updatesList.items.length > 0 ? " •" : ""}
            </button>
          </div>

          {tab === "updates" ? (
            <button
              type="button"
              onClick={() => void onMarkAllSeen()}
              disabled={markBusy || updatesList.loading || updatesList.items.length === 0}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              {markBusy ? "Saving…" : "Mark all seen"}
            </button>
          ) : null}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {tab === "feed" ? (
            <label className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={unwatched}
                onChange={(e) => setFilters({ unwatched: e.target.checked, creator })}
                className={ui.control.checkbox}
              />
              Unwatched only
            </label>
          ) : (
            <div className="text-sm text-muted-foreground">Showing unseen updates only.</div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="text-sm text-muted-foreground">Creator</div>
            <select
              value={creator ?? ""}
              onChange={(e) => setFilters({ unwatched, creator: e.target.value || null })}
              className={cx(ui.control.base, "h-10 sm:w-64")}
              aria-label="Filter by creator"
              disabled={followingLoading || Boolean(followingError)}
            >
              <option value="">All creators</option>
              {following.map((it) => (
                <option key={it.userId} value={it.userId}>
                  {it.displayName}
                  {updatesCreators.has(it.userId) ? " (new)" : ""}
                </option>
              ))}
            </select>
            {followingError ? (
              <div className="text-xs text-muted-foreground">Couldn’t load creators.</div>
            ) : null}
          </div>
        </div>
      </div>

      {tab === "updates" ? (
        updatesList.loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className={cx("h-56", ui.skeleton)} />
            ))}
          </div>
        ) : updatesList.error ? (
          <div className={cx(ui.banner.base, ui.banner.error)}>
            <div className="font-medium">Couldn’t load updates</div>
            <div className="mt-1 text-muted-foreground">{updatesList.error}</div>
          </div>
        ) : updatesList.items.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">No updates</div>
            <div className="mt-1 text-sm text-muted-foreground">You’re all caught up.</div>
          </div>
        ) : updatesFiltered.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">No matches</div>
            <div className="mt-1 text-sm text-muted-foreground">
              This creator has no unseen updates right now.
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setFilters({ unwatched, creator: null })}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                Clear creator filter
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {updatesFiltered.map((it) => {
                const createdAtLabel = (() => {
                  try {
                    return new Date(it.createdAt).toLocaleString();
                  } catch {
                    return it.createdAt;
                  }
                })();

                return (
                  <div key={`${it.kind}:${it.video.videoId}:${it.createdAt}`} className="space-y-2">
                    <VideoCard
                      video={it.video}
                      href={`/watch/${encodeURIComponent(it.video.videoId)}`}
                      showStatus={false}
                    />
                    <div className="text-xs text-muted-foreground">New upload · {createdAtLabel}</div>
                  </div>
                );
              })}
            </div>

            {updatesList.hasMore ? (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={updatesList.loadMore}
                  disabled={updatesList.loadingMore}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
                >
                  {updatesList.loadingMore ? "Loading…" : "Load more"}
                </button>
              </div>
            ) : null}
          </div>
        )
      ) : list.loading ? (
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
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">
            {unwatched ? "No unwatched videos" : "No matches"}
          </div>
          <div className="mt-1 text-sm text-muted-foreground">
            {unwatched
              ? "Everything in your feed is currently marked as watched."
              : creator
                ? "This creator has no videos in your feed right now."
                : "Try adjusting your filters."}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setFilters({ unwatched: false, creator: null })}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Clear filters
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {filteredItems.map((v) => (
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
