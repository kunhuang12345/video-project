/* eslint-disable @next/next/no-img-element */
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

type VideoListItem = {
  videoId: string;
  title: string;
  description: string;
  status: string;
  publishedAt?: string | null;
  createdAt?: string;
};

type VideoListResponse = {
  items: VideoListItem[];
};

function formatWhen(value?: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString();
}

export default function Home() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<VideoListItem[]>([]);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch("/api/v1/videos?limit=24", {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });
        if (!res.ok) {
          throw new Error(`Request failed: ${res.status}`);
        }
        const data = (await res.json()) as VideoListResponse;
        setItems(Array.isArray(data.items) ? data.items : []);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load videos");
        }
      } finally {
        setLoading(false);
      }
    })();
    return () => ac.abort();
  }, []);

  const content = useMemo(() => {
    if (loading) {
      return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl border border-white/10 bg-white/5"
            />
          ))}
        </div>
      );
    }

    if (error) {
      return (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5">
          <div className="text-sm font-medium">Couldn’t load videos</div>
          <div className="mt-1 text-sm text-zinc-300">{error}</div>
          <div className="mt-4">
            <button
              type="button"
              onClick={() => location.reload()}
              className="rounded-lg bg-white px-3 py-2 text-sm font-medium text-zinc-950 hover:bg-zinc-200"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    if (items.length === 0) {
      return (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
          <div className="text-sm font-medium">No videos yet</div>
          <div className="mt-1 text-sm text-zinc-400">
            Phase 0 should seed a demo video automatically. If you see this,
            check `docker compose logs api` and `docker compose logs minio-init`.
          </div>
          <div className="mt-5">
            <Link
              href="/upload"
              className="inline-flex items-center rounded-lg bg-white px-3 py-2 text-sm font-medium text-zinc-950 hover:bg-zinc-200"
            >
              Upload an MP4
            </Link>
          </div>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((v) => (
          <Link
            key={v.videoId}
            href={`/watch/${encodeURIComponent(v.videoId)}`}
            className="group rounded-2xl border border-white/10 bg-white/5 p-4 transition hover:border-white/20 hover:bg-white/10"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{v.title}</div>
                <div className="mt-1 line-clamp-2 text-xs text-zinc-400">
                  {v.description || "—"}
                </div>
              </div>
              <span className="shrink-0 rounded-full border border-white/15 bg-black/30 px-2 py-1 text-[10px] text-zinc-300">
                {v.status}
              </span>
            </div>

            <div className="mt-4 flex items-center justify-between text-xs text-zinc-400">
              <span>{formatWhen(v.publishedAt) ?? "—"}</span>
              <span className="text-zinc-300 group-hover:text-white">
                Watch →
              </span>
            </div>
          </Link>
        ))}
      </div>
    );
  }, [error, items, loading]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Latest videos
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Seeded demo content + upload/playback loop (Phase 0).
          </p>
        </div>
        <Link
          href="/upload"
          className="inline-flex items-center justify-center rounded-xl bg-white px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-zinc-200"
        >
          Upload MP4
        </Link>
      </div>

      {content}
    </div>
  );
}
