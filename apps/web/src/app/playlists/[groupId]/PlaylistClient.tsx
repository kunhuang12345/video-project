"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import VideoCover from "@/app/_components/VideoCover";
import { ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { useHybridList } from "@/lib/hybridList";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

function decodeName(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const raw = (data as Record<string, unknown>).name;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

function decodeDescription(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const raw = (data as Record<string, unknown>).description;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

export default function PlaylistClient({ groupId }: { groupId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [name, setName] = useState<string | null>(null);
  const [description, setDescription] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [ownerManageAvailable, setOwnerManageAvailable] = useState(false);

  useEffect(() => {
    queueMicrotask(() => {
      setToken(getStoredAuthToken());
    });
  }, []);

  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    let canceled = false;

    async function checkOwner(): Promise<void> {
      if (!authHeader) {
        if (!canceled) setOwnerManageAvailable(false);
        return;
      }

      try {
        const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}`), {
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          if (!canceled) {
            setToken(null);
            setOwnerManageAvailable(false);
          }
          return;
        }

        if (res.ok) {
          if (!canceled) setOwnerManageAvailable(true);
          return;
        }

        if (!canceled) setOwnerManageAvailable(false);
      } catch {
        if (!canceled) setOwnerManageAvailable(false);
      }
    }

    void checkOwner();

    return () => {
      canceled = true;
    };
  }, [authHeader, groupId]);

  const list = useHybridList<VideoListItem>({
    enabled: true,
    key: `playlist:${groupId}`,
    endpoint: `/v1/groups/${encodeURIComponent(groupId)}`,
    baseQuery: "",
    pageSize: 24,
    maxLimit: 200,
    notFoundMessage: "Playlist not found.",
    extractItems: extractVideoItems,
    onData: (data) => {
      setName((prev) => prev ?? decodeName(data));
      setDescription((prev) => prev ?? decodeDescription(data));
    },
  });

  const playlistName = useMemo(() => name ?? "Playlist", [name]);
  const playlistDescription = useMemo(() => description ?? "", [description]);

  const firstVideoId = useMemo(() => list.items[0]?.videoId ?? null, [list.items]);

  const playAllHref = useMemo(() => {
    if (!firstVideoId) return null;
    const params = new URLSearchParams();
    params.set("groupId", groupId);
    return `/watch/${encodeURIComponent(firstVideoId)}?${params.toString()}`;
  }, [firstVideoId, groupId]);

  const shuffleSeed = useCallback(() => {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return String(buf[0] ?? Date.now());
    }
    return String(Date.now());
  }, []);

  const onShufflePlay = useCallback(() => {
    if (!firstVideoId) return;
    const params = new URLSearchParams();
    params.set("groupId", groupId);
    params.set("shuffle", "1");
    params.set("seed", shuffleSeed());
    router.push(`/watch/${encodeURIComponent(firstVideoId)}?${params.toString()}`);
  }, [firstVideoId, groupId, router, shuffleSeed]);

  const copyLink = useCallback(async () => {
    if (typeof window === "undefined") return;
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      toast({ variant: "success", title: "Link copied.", description: url });
    } catch {
      toast({
        variant: "error",
        title: "Copy failed.",
        description: "Your browser blocked clipboard access. You can copy the link from the address bar.",
      });
    }
  }, [toast]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{playlistName}</h1>
          {playlistDescription ? (
            <p className="mt-2 text-sm text-muted-foreground whitespace-pre-wrap">{playlistDescription}</p>
          ) : null}
          <p className="mt-1 text-sm text-muted-foreground">
            Public playlists show published videos only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {playAllHref ? (
            <Link
              href={playAllHref}
              className={[ui.button.base, ui.button.primary, ui.button.sm].join(" ")}
            >
              Play all
            </Link>
          ) : null}
          {firstVideoId ? (
            <button
              type="button"
              onClick={onShufflePlay}
              className={[ui.button.base, ui.button.secondary, ui.button.sm].join(" ")}
            >
              Shuffle play
            </button>
          ) : null}
          <button
            type="button"
            onClick={copyLink}
            className={[ui.button.base, ui.button.secondary, ui.button.sm].join(" ")}
          >
            Copy link
          </button>
          {ownerManageAvailable ? (
            <Link
              href={`/groups/${encodeURIComponent(groupId)}`}
              className={[ui.button.base, ui.button.secondary, ui.button.sm].join(" ")}
            >
              Manage playlist
            </Link>
          ) : null}
          <Link
            href="/?view=groups"
            className={[ui.button.base, ui.button.secondary, ui.button.sm].join(" ")}
          >
            Browse groups
          </Link>
        </div>
      </div>

      {list.items.length > 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="text-sm font-semibold">Share preview</div>
          <div className="mt-1 text-sm text-muted-foreground">
            What people see when you share this playlist link.
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-[220px,1fr]">
            <VideoCover thumbnailUrl={list.items[0]?.thumbnailUrl ?? null} />
            <div className="min-w-0">
              <div className="text-base font-semibold">{playlistName}</div>
              <div className="mt-2 text-sm text-muted-foreground">
                {playlistDescription || "No description yet."}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {list.loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className={`h-44 ${ui.skeleton}`} />
          ))}
        </div>
      ) : list.error ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">{list.error}</div>
          <div className="mt-1 text-sm text-muted-foreground">
            This playlist might be private, hidden, or empty.
          </div>
        </div>
      ) : list.items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">No videos</div>
          <div className="mt-1 text-sm text-muted-foreground">
            This playlist has no published videos yet.
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {list.items.map((v) => (
              <VideoCard
                key={v.videoId}
                video={v}
                href={`/watch/${encodeURIComponent(v.videoId)}?groupId=${encodeURIComponent(groupId)}`}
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
                className={[ui.button.base, ui.button.secondary, ui.button.md].join(" ")}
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
