"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Video = {
  videoId: string;
  title: string;
  description: string;
  status: string;
  publishedAt?: string | null;
  createdAt?: string;
};

type PlaybackUrlResponse = {
  url: string;
  expiresAt: string;
};

export default function WatchClient({ videoId }: { videoId: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<Video | null>(null);
  const [playback, setPlayback] = useState<PlaybackUrlResponse | null>(null);

  const refreshPlaybackUrl = useCallback(async () => {
    const res = await fetch(
      `/api/v1/videos/${encodeURIComponent(videoId)}/playback-url`,
      {
        headers: { accept: "application/json" },
      },
    );
    if (!res.ok) throw new Error(`Playback URL failed: ${res.status}`);
    const data = (await res.json()) as PlaybackUrlResponse;
    setPlayback(data);
  }, [videoId]);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        setLoading(true);
        setError(null);

        const [videoRes, playbackRes] = await Promise.all([
          fetch(`/api/v1/videos/${encodeURIComponent(videoId)}`, {
            signal: ac.signal,
            headers: { accept: "application/json" },
          }),
          fetch(`/api/v1/videos/${encodeURIComponent(videoId)}/playback-url`, {
            signal: ac.signal,
            headers: { accept: "application/json" },
          }),
        ]);

        if (!videoRes.ok) throw new Error(`Video load failed: ${videoRes.status}`);
        if (!playbackRes.ok) throw new Error(`Playback URL failed: ${playbackRes.status}`);

        setVideo((await videoRes.json()) as Video);
        setPlayback((await playbackRes.json()) as PlaybackUrlResponse);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load video");
        }
      } finally {
        setLoading(false);
      }
    })();
    return () => ac.abort();
  }, [videoId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-72 animate-pulse rounded-lg bg-white/10" />
        <div className="aspect-video w-full animate-pulse rounded-2xl border border-white/10 bg-white/5" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-5">
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5">
          <div className="text-sm font-medium">Couldn’t load this video</div>
          <div className="mt-1 text-sm text-zinc-300">{error}</div>
          <div className="mt-4 flex gap-2">
            <Link
              href="/"
              className="rounded-lg bg-white px-3 py-2 text-sm font-medium text-zinc-950 hover:bg-zinc-200"
            >
              Back
            </Link>
            <button
              type="button"
              onClick={() => location.reload()}
              className="rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm font-medium text-zinc-100 hover:bg-white/10"
            >
              Reload
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!video || !playback) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
        <div className="text-sm text-zinc-300">Missing data.</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{video.title}</h1>
        <div className="text-sm text-zinc-400">{video.description}</div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/10 bg-black">
        <video
          key={playback.url}
          controls
          preload="metadata"
          className="aspect-video w-full"
          src={playback.url}
        />
      </div>

      <div className="flex flex-col gap-2 text-xs text-zinc-400 sm:flex-row sm:items-center sm:justify-between">
        <div>
          Playback URL expires at{" "}
          <span className="text-zinc-200">{playback.expiresAt}</span>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => refreshPlaybackUrl().catch((e) => setError(String(e)))}
            className="rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-white/10"
          >
            Refresh playback URL
          </button>
          <Link
            href="/upload"
            className="rounded-lg bg-white px-3 py-2 text-xs font-medium text-zinc-950 hover:bg-zinc-200"
          >
            Upload another
          </Link>
        </div>
      </div>
    </div>
  );
}

