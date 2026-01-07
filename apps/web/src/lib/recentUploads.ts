"use client";

export type RecentUpload = {
  videoId: string;
  title: string;
  createdAt: string;
};

const STORAGE_KEY = "vedio:recentUploads:v1";
const MAX_ITEMS = 5;

function safeParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function normalizeString(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  return trimmed ? trimmed : null;
}

function normalizeRecentUpload(v: unknown): RecentUpload | null {
  if (!v || typeof v !== "object") return null;
  const raw = v as Record<string, unknown>;
  const videoId = normalizeString(raw.videoId);
  const title = normalizeString(raw.title) ?? videoId;
  const createdAt = normalizeString(raw.createdAt);
  if (!videoId || !title || !createdAt) return null;
  return { videoId, title, createdAt };
}

export function readRecentUploads(): RecentUpload[] {
  if (typeof window === "undefined") return [];
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return [];

  const parsed = safeParseJson(raw);
  if (!Array.isArray(parsed)) return [];

  return parsed
    .map(normalizeRecentUpload)
    .filter((it): it is RecentUpload => Boolean(it))
    .slice(0, MAX_ITEMS);
}

export function writeRecentUploads(items: RecentUpload[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
}

export function addRecentUpload(args: { videoId: string; title: string }): RecentUpload[] {
  const now = new Date().toISOString();
  const item: RecentUpload = {
    videoId: args.videoId,
    title: args.title.trim() ? args.title.trim() : args.videoId,
    createdAt: now,
  };

  const prev = readRecentUploads();
  const next = [item, ...prev.filter((p) => p.videoId !== item.videoId)].slice(0, MAX_ITEMS);
  writeRecentUploads(next);
  return next;
}

export function clearRecentUploads(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
}
