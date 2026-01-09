"use client";

import { useSyncExternalStore } from "react";

export type DownloadItem = {
  videoId: string;
  title: string;
  thumbnailUrl: string | null;
  savedAt: string;
};

type DownloadsStateV1 = {
  version: 1;
  items: DownloadItem[];
};

const STORAGE_KEY = "vedio.downloads.v1";
const DOWNLOADS_EVENT = "vedio:downloads-changed";
const VERSION = 1 as const;
const MAX_ITEMS = 100;

const EMPTY_STATE: DownloadsStateV1 = { version: VERSION, items: [] };

function safeParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function normalizeString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function normalizeItem(value: unknown): DownloadItem | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const videoId = normalizeString(raw.videoId);
  if (!videoId) return null;

  const title = normalizeString(raw.title) ?? videoId;
  const thumbnailUrl = normalizeString(raw.thumbnailUrl);
  const savedAt = normalizeString(raw.savedAt) ?? new Date().toISOString();
  return { videoId, title, thumbnailUrl: thumbnailUrl ?? null, savedAt };
}

function normalizeState(value: unknown): DownloadsStateV1 {
  if (!value || typeof value !== "object") return EMPTY_STATE;
  const raw = value as Record<string, unknown>;
  if (raw.version !== VERSION) return EMPTY_STATE;

  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  const out: DownloadItem[] = [];
  const seen = new Set<string>();

  for (const it of itemsRaw) {
    const item = normalizeItem(it);
    if (!item) continue;
    if (seen.has(item.videoId)) continue;
    seen.add(item.videoId);
    out.push(item);
    if (out.length >= MAX_ITEMS) break;
  }

  return { version: VERSION, items: out };
}

let hydrated = false;
let currentState: DownloadsStateV1 = EMPTY_STATE;

function readStateFromStorage(): DownloadsStateV1 {
  if (typeof window === "undefined") return EMPTY_STATE;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return EMPTY_STATE;
  return normalizeState(safeParseJson(raw));
}

function ensureHydrated(): void {
  if (hydrated) return;
  hydrated = true;
  currentState = readStateFromStorage();
}

function writeState(next: DownloadsStateV1): void {
  if (typeof window === "undefined") return;
  currentState = next;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }

  try {
    window.dispatchEvent(new Event(DOWNLOADS_EVENT));
  } catch {
    // ignore
  }
}

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const onDownloads = () => callback();
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    currentState = readStateFromStorage();
    callback();
  };

  window.addEventListener(DOWNLOADS_EVENT, onDownloads);
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener(DOWNLOADS_EVENT, onDownloads);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): DownloadsStateV1 {
  ensureHydrated();
  return currentState;
}

function getServerSnapshot(): DownloadsStateV1 {
  return EMPTY_STATE;
}

export function useDownloads(): DownloadItem[] {
  return useSyncExternalStore(subscribe, () => getSnapshot().items, () => getServerSnapshot().items);
}

export function getDownloadItems(): DownloadItem[] {
  ensureHydrated();
  return currentState.items;
}

export function isDownloaded(videoId: string): boolean {
  const id = normalizeString(videoId);
  if (!id) return false;
  return getDownloadItems().some((it) => it.videoId === id);
}

export function clearDownloads(): void {
  writeState(EMPTY_STATE);
}

export function removeDownload(videoId: string): void {
  const id = normalizeString(videoId);
  if (!id) return;
  const prev = getDownloadItems();
  const next = prev.filter((it) => it.videoId !== id);
  if (next.length === prev.length) return;
  writeState({ version: VERSION, items: next });
}

export function addDownload(input: {
  videoId: string;
  title?: string | null;
  thumbnailUrl?: string | null;
  savedAt?: string;
}): void {
  const videoId = normalizeString(input.videoId);
  if (!videoId) return;

  const title = normalizeString(input.title) ?? videoId;
  const thumbnailUrl = normalizeString(input.thumbnailUrl);
  const savedAt = normalizeString(input.savedAt) ?? new Date().toISOString();

  const prev = getDownloadItems();
  const next: DownloadItem[] = [
    { videoId, title, thumbnailUrl: thumbnailUrl ?? null, savedAt },
    ...prev.filter((it) => it.videoId !== videoId),
  ].slice(0, MAX_ITEMS);

  writeState({ version: VERSION, items: next });
}

