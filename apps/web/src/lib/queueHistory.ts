"use client";

import { useSyncExternalStore } from "react";

export type QueueWatchHistoryItem = {
  videoId: string;
  title: string;
  thumbnailUrl: string | null;
  watchedAt: string;
};

type QueueWatchHistoryStateV1 = {
  version: 1;
  items: QueueWatchHistoryItem[];
};

const STORAGE_KEY = "vedio.queueHistory.v1";
const HISTORY_EVENT = "vedio:queue-history-changed";
const VERSION = 1 as const;
const MAX_ITEMS = 30;

const EMPTY_STATE: QueueWatchHistoryStateV1 = { version: VERSION, items: [] };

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

function normalizeItem(value: unknown): QueueWatchHistoryItem | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const videoId = normalizeString(raw.videoId);
  if (!videoId) return null;

  const title = normalizeString(raw.title) ?? videoId;
  const thumbnailUrl = normalizeString(raw.thumbnailUrl);
  const watchedAt = normalizeString(raw.watchedAt) ?? new Date().toISOString();

  return { videoId, title, thumbnailUrl: thumbnailUrl ?? null, watchedAt };
}

function normalizeState(value: unknown): QueueWatchHistoryStateV1 {
  if (!value || typeof value !== "object") return EMPTY_STATE;
  const raw = value as Record<string, unknown>;
  if (raw.version !== VERSION) return EMPTY_STATE;

  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  const out: QueueWatchHistoryItem[] = [];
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
let currentState: QueueWatchHistoryStateV1 = EMPTY_STATE;

function readStateFromStorage(): QueueWatchHistoryStateV1 {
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

function writeState(next: QueueWatchHistoryStateV1): void {
  if (typeof window === "undefined") return;
  currentState = next;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }

  try {
    window.dispatchEvent(new Event(HISTORY_EVENT));
  } catch {
    // ignore
  }
}

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const onHistory = () => callback();
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    currentState = readStateFromStorage();
    callback();
  };

  window.addEventListener(HISTORY_EVENT, onHistory);
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener(HISTORY_EVENT, onHistory);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): QueueWatchHistoryStateV1 {
  ensureHydrated();
  return currentState;
}

function getServerSnapshot(): QueueWatchHistoryStateV1 {
  return EMPTY_STATE;
}

export function useQueueWatchHistory(): QueueWatchHistoryItem[] {
  return useSyncExternalStore(
    subscribe,
    () => getSnapshot().items,
    () => getServerSnapshot().items,
  );
}

export function getQueueWatchHistoryItems(): QueueWatchHistoryItem[] {
  ensureHydrated();
  return currentState.items;
}

export function clearQueueWatchHistory(): void {
  writeState(EMPTY_STATE);
}

export function removeQueueWatchHistory(videoId: string): void {
  const id = normalizeString(videoId);
  if (!id) return;
  const prev = getQueueWatchHistoryItems();
  const next = prev.filter((it) => it.videoId !== id);
  if (next.length === prev.length) return;
  writeState({ version: VERSION, items: next });
}

export function recordQueueWatchHistory(input: {
  videoId: string;
  title?: string | null;
  thumbnailUrl?: string | null;
  watchedAt?: string;
}): void {
  const videoId = normalizeString(input.videoId);
  if (!videoId) return;
  const title = normalizeString(input.title) ?? videoId;
  const thumbnailUrl = normalizeString(input.thumbnailUrl);
  const watchedAt = normalizeString(input.watchedAt) ?? new Date().toISOString();

  const prev = getQueueWatchHistoryItems();
  const next: QueueWatchHistoryItem[] = [
    { videoId, title, thumbnailUrl: thumbnailUrl ?? null, watchedAt },
    ...prev.filter((it) => it.videoId !== videoId),
  ].slice(0, MAX_ITEMS);

  writeState({ version: VERSION, items: next });
}

