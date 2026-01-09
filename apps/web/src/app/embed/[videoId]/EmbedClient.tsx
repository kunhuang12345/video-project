"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import VideoPlayer from "@/app/_components/VideoPlayer";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { apiPath } from "@/lib/apiBasePath";
import { shortId } from "@/lib/p5Discoverability";
import { bearerToken, getStoredAuthToken } from "@/lib/uploadAuth";

type VideoResponse = {
  videoId: string;
  title?: string;
  thumbnailUrl?: string | null;
  creatorUserId?: string | null;
  creatorDisplayName?: string | null;
};

type PlaybackUrlResponse = { url: string; expiresAt?: string | null };

export default function EmbedClient({ videoId }: { videoId: string }) {
  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<VideoResponse | null>(null);
  const [playback, setPlayback] = useState<PlaybackUrlResponse | null>(null);

  useEffect(() => {
    queueMicrotask(() => setToken(getStoredAuthToken()));
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        setLoading(true);
        setError(null);

        const headers: Record<string, string> = { accept: "application/json" };
        if (authHeader) headers.Authorization = authHeader;

        const [videoRes, playbackRes] = await Promise.all([
          fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}`), {
            signal: ac.signal,
            headers,
          }),
          fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/playback-url`), {
            signal: ac.signal,
            headers,
          }),
        ]);

        if (!videoRes.ok) throw new Error(`Video failed: ${videoRes.status}`);
        if (!playbackRes.ok) throw new Error(`Playback URL failed: ${playbackRes.status}`);

        setVideo((await videoRes.json()) as VideoResponse);
        setPlayback((await playbackRes.json()) as PlaybackUrlResponse);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load");
        }
      } finally {
        setLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, videoId]);

  const creatorUserId = (video?.creatorUserId ?? "").trim() || null;
  const creatorName = useMemo(() => {
    const raw = (video?.creatorDisplayName ?? "").trim();
    if (raw) return raw;
    if (!creatorUserId) return null;
    return shortId(creatorUserId);
  }, [creatorUserId, video?.creatorDisplayName]);

  if (loading) {
    return <div className={cx("h-56", ui.skeleton)} />;
  }

  if (error || !video || !playback?.url) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-6">
        <div className="text-sm font-medium">Embed unavailable</div>
        <div className="mt-1 text-sm text-muted-foreground">{error ?? "Not found."}</div>
        <div className="mt-4">
          <Link href={`/watch/${encodeURIComponent(videoId)}`} className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Open on site
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-3 p-4">
      <div className="overflow-hidden rounded-2xl border border-border bg-surface">
        <VideoPlayer
          src={playback.url}
          title={video.title}
          poster={video.thumbnailUrl ?? null}
        />
      </div>
      <div className="flex flex-col gap-1">
        <div className="text-sm font-semibold">{video.title ?? "Untitled"}</div>
        {creatorUserId && creatorName ? (
          <Link
            href={`/channel/${encodeURIComponent(creatorUserId)}`}
            className="w-fit text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            target="_top"
          >
            {creatorName}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

