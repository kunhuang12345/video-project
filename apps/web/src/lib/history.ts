"use client";

import { useSyncExternalStore } from "react";

export type WatchHistoryItem = {
  videoId: string;
  watchedAt: string;
};

type WatchHistoryStateV1 = {
  version: 1;
  items: WatchHistoryItem[];
};

const STORAGE_KEY = "vedio.history.v1";
const HISTORY_EVENT = "vedio:history-changed";
const VERSION = 1 as const;
const MAX_ITEMS = 50;

const EMPTY_STATE: WatchHistoryStateV1 = { version: VERSION, items: [] };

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

function normalizeItem(value: unknown): WatchHistoryItem | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const videoId = normalizeString(raw.videoId);
  if (!videoId) return null;
  const watchedAt = normalizeString(raw.watchedAt) ?? new Date().toISOString();
  return { videoId, watchedAt };
}

function normalizeState(value: unknown): WatchHistoryStateV1 {
  if (!value || typeof value !== "object") return EMPTY_STATE;
  const raw = value as Record<string, unknown>;
  if (raw.version !== VERSION) return EMPTY_STATE;

  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  const out: WatchHistoryItem[] = [];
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
let currentState: WatchHistoryStateV1 = EMPTY_STATE;

function readStateFromStorage(): WatchHistoryStateV1 {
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

function writeState(next: WatchHistoryStateV1): void {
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

function getSnapshot(): WatchHistoryStateV1 {
  ensureHydrated();
  return currentState;
}

function getServerSnapshot(): WatchHistoryStateV1 {
  return EMPTY_STATE;
}

export function useWatchHistory(): WatchHistoryItem[] {
  return useSyncExternalStore(subscribe, () => getSnapshot().items, () => getServerSnapshot().items);
}

export function getWatchHistoryItems(): WatchHistoryItem[] {
  ensureHydrated();
  return currentState.items;
}

export function clearWatchHistory(): void {
  writeState(EMPTY_STATE);
}

export function removeWatchHistory(videoId: string): void {
  const id = normalizeString(videoId);
  if (!id) return;

  const prev = getWatchHistoryItems();
  if (!prev.some((it) => it.videoId === id)) return;
  writeState({ version: VERSION, items: prev.filter((it) => it.videoId !== id) });
}

export function recordWatchHistory(videoId: string, watchedAt: string = new Date().toISOString()): void {
  const id = normalizeString(videoId);
  if (!id) return;

  const prev = getWatchHistoryItems();
  const next: WatchHistoryItem[] = [{ videoId: id, watchedAt }, ...prev.filter((it) => it.videoId !== id)].slice(
    0,
    MAX_ITEMS,
  );
  writeState({ version: VERSION, items: next });
}
