"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { useHybridList } from "@/lib/hybridList";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import type { VideoListItem } from "@/lib/videoModels";

type NotificationsApiItem = {
  kind?: unknown;
  video?: unknown;
  createdAt?: unknown;
};

type NotificationsListItem = {
  kind: "new_video";
  video: VideoListItem;
  createdAt: string;
};

function normalizeNotificationsItems(data: unknown): NotificationsListItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const items = Array.isArray(raw.items) ? raw.items : [];
  return items.flatMap((it): NotificationsListItem[] => {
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

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

export default function NotificationsClient() {
  const router = useRouter();
  const { toast } = useToast();

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    if (token) return;
    router.replace(loginHref("/notifications"));
  }, [router, token]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref("/notifications"));
  }, [router]);

  const [reloadNonce, setReloadNonce] = useState(0);

  const list = useHybridList<NotificationsListItem>({
    enabled: Boolean(authHeader),
    key: `notifications:${Boolean(authHeader)}:${reloadNonce}`,
    endpoint: "/v1/me/notifications",
    baseQuery: "",
    pageSize: 24,
    maxLimit: 200,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized,
    extractItems: normalizeNotificationsItems,
    notFoundMessage: "Notifications aren’t available yet.",
  });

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

      setReloadNonce((n) => n + 1);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            New videos from creators you follow since you last checked.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void onMarkAllSeen()}
            disabled={markBusy || list.loading || list.items.length === 0}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            {markBusy ? "Saving…" : "Mark all seen"}
          </button>
          <Link href="/" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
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
        <ErrorState title="Couldn’t load Notifications" message={list.error} />
      ) : list.items.length === 0 ? (
        <EmptyState
          title="No notifications"
          description="You’re all caught up. Follow creators to get notified about new uploads."
          actions={
            <Link href="/creators" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
              Find creators
            </Link>
          }
        />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {list.items.map((it) => {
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

