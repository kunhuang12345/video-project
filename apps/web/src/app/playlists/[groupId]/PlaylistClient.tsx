"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { useHybridList } from "@/lib/hybridList";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

function decodeName(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const raw = (data as Record<string, unknown>).name;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

export default function PlaylistClient({ groupId }: { groupId: string }) {
  const { toast } = useToast();
  const [name, setName] = useState<string | null>(null);

  const list = useHybridList<VideoListItem>({
    enabled: true,
    key: `playlist:${groupId}`,
    endpoint: `/v1/groups/${encodeURIComponent(groupId)}`,
    baseQuery: "",
    pageSize: 24,
    maxLimit: 200,
    notFoundMessage: "Playlist not found.",
    extractItems: extractVideoItems,
    onData: (data) => setName((prev) => prev ?? decodeName(data)),
  });

  const playlistName = useMemo(() => name ?? "Playlist", [name]);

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
          <p className="mt-1 text-sm text-muted-foreground">
            Public playlists show published videos only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={copyLink}
            className={[ui.button.base, ui.button.secondary, ui.button.sm].join(" ")}
          >
            Copy link
          </button>
          <Link
            href="/?view=groups"
            className={[ui.button.base, ui.button.secondary, ui.button.sm].join(" ")}
          >
            Browse groups
          </Link>
        </div>
      </div>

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

