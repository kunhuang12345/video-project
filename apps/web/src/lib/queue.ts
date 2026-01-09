"use client";

import { useSyncExternalStore } from "react";

export type QueueItem = {
  videoId: string;
  title?: string;
  thumbnailUrl?: string | null;
};

type QueueStateV1 = {
  version: 1;
  items: QueueItem[];
};

const STORAGE_KEY = "vedio.queue.v1";
const QUEUE_EVENT = "vedio:queue-changed";
const REPEAT_ALL_KEY = "vedio.queue.repeatAll.v1";
const QUEUE_REPEAT_EVENT = "vedio:queue-repeat-all-changed";
const AUTO_ADD_WATCHED_KEY = "vedio.queue.autoAddWatched.v1";
const QUEUE_AUTO_ADD_WATCHED_EVENT = "vedio:queue-auto-add-watched-changed";
const VERSION = 1 as const;

const MAX_QUEUE_ITEMS = 200;

const EMPTY_STATE: QueueStateV1 = { version: VERSION, items: [] };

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

function normalizeQueueItem(value: unknown): QueueItem | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;

  const videoId = normalizeString(raw.videoId);
  if (!videoId) return null;

  const title = normalizeString(raw.title) ?? undefined;
  const thumbnailUrl = normalizeString(raw.thumbnailUrl);

  return {
    videoId,
    title,
    thumbnailUrl: thumbnailUrl ?? null,
  };
}

function normalizeState(value: unknown): QueueStateV1 {
  if (!value || typeof value !== "object") return EMPTY_STATE;
  const raw = value as Record<string, unknown>;
  const version = raw.version;
  if (version !== VERSION) return EMPTY_STATE;

  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  const deduped: QueueItem[] = [];
  const seen = new Set<string>();

  for (const it of itemsRaw) {
    const item = normalizeQueueItem(it);
    if (!item) continue;
    if (seen.has(item.videoId)) continue;
    seen.add(item.videoId);
    deduped.push(item);
    if (deduped.length >= MAX_QUEUE_ITEMS) break;
  }

  return { version: VERSION, items: deduped };
}

let hydrated = false;
let currentState: QueueStateV1 = EMPTY_STATE;

function readStateFromStorage(): QueueStateV1 {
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

function writeState(next: QueueStateV1): void {
  if (typeof window === "undefined") return;
  currentState = next;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore write failures; keep in-memory snapshot so UI stays consistent
  }

  try {
    window.dispatchEvent(new Event(QUEUE_EVENT));
  } catch {
    // ignore
  }
}

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const onQueue = () => callback();
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    currentState = readStateFromStorage();
    callback();
  };

  window.addEventListener(QUEUE_EVENT, onQueue);
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener(QUEUE_EVENT, onQueue);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): QueueStateV1 {
  ensureHydrated();
  return currentState;
}

function getServerSnapshot(): QueueStateV1 {
  return EMPTY_STATE;
}

export function useQueue(): QueueStateV1 {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

let repeatAllHydrated = false;
let repeatAllEnabled = false;

function readRepeatAllFromStorage(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(REPEAT_ALL_KEY) === "1";
  } catch {
    return false;
  }
}

function ensureRepeatAllHydrated(): void {
  if (repeatAllHydrated) return;
  repeatAllHydrated = true;
  repeatAllEnabled = readRepeatAllFromStorage();
}

function writeRepeatAll(next: boolean): void {
  if (typeof window === "undefined") return;
  repeatAllHydrated = true;
  repeatAllEnabled = next;

  try {
    window.localStorage.setItem(REPEAT_ALL_KEY, next ? "1" : "0");
  } catch {
    // ignore storage failures; keep in-memory snapshot so UI stays consistent
  }

  try {
    window.dispatchEvent(new Event(QUEUE_REPEAT_EVENT));
  } catch {
    // ignore
  }
}

function subscribeRepeatAll(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const onRepeat = () => callback();
  const onStorage = (e: StorageEvent) => {
    if (e.key !== REPEAT_ALL_KEY) return;
    repeatAllHydrated = true;
    repeatAllEnabled = readRepeatAllFromStorage();
    callback();
  };

  window.addEventListener(QUEUE_REPEAT_EVENT, onRepeat);
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener(QUEUE_REPEAT_EVENT, onRepeat);
    window.removeEventListener("storage", onStorage);
  };
}

function getRepeatAllSnapshot(): boolean {
  ensureRepeatAllHydrated();
  return repeatAllEnabled;
}

function getRepeatAllServerSnapshot(): boolean {
  return false;
}

export function useQueueRepeatAll(): boolean {
  return useSyncExternalStore(
    subscribeRepeatAll,
    getRepeatAllSnapshot,
    getRepeatAllServerSnapshot,
  );
}

export function getQueueRepeatAll(): boolean {
  ensureRepeatAllHydrated();
  return repeatAllEnabled;
}

export function setQueueRepeatAll(enabled: boolean): void {
  writeRepeatAll(Boolean(enabled));
}

let autoAddWatchedHydrated = false;
let autoAddWatchedEnabled = false;

function readAutoAddWatchedFromStorage(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(AUTO_ADD_WATCHED_KEY) === "1";
  } catch {
    return false;
  }
}

function ensureAutoAddWatchedHydrated(): void {
  if (autoAddWatchedHydrated) return;
  autoAddWatchedHydrated = true;
  autoAddWatchedEnabled = readAutoAddWatchedFromStorage();
}

function writeAutoAddWatched(next: boolean): void {
  if (typeof window === "undefined") return;
  autoAddWatchedHydrated = true;
  autoAddWatchedEnabled = next;

  try {
    window.localStorage.setItem(AUTO_ADD_WATCHED_KEY, next ? "1" : "0");
  } catch {
    // ignore storage failures; keep in-memory snapshot so UI stays consistent
  }

  try {
    window.dispatchEvent(new Event(QUEUE_AUTO_ADD_WATCHED_EVENT));
  } catch {
    // ignore
  }
}

function subscribeAutoAddWatched(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const onFlag = () => callback();
  const onStorage = (e: StorageEvent) => {
    if (e.key !== AUTO_ADD_WATCHED_KEY) return;
    autoAddWatchedHydrated = true;
    autoAddWatchedEnabled = readAutoAddWatchedFromStorage();
    callback();
  };

  window.addEventListener(QUEUE_AUTO_ADD_WATCHED_EVENT, onFlag);
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener(QUEUE_AUTO_ADD_WATCHED_EVENT, onFlag);
    window.removeEventListener("storage", onStorage);
  };
}

function getAutoAddWatchedSnapshot(): boolean {
  ensureAutoAddWatchedHydrated();
  return autoAddWatchedEnabled;
}

function getAutoAddWatchedServerSnapshot(): boolean {
  return false;
}

export function useQueueAutoAddWatched(): boolean {
  return useSyncExternalStore(
    subscribeAutoAddWatched,
    getAutoAddWatchedSnapshot,
    getAutoAddWatchedServerSnapshot,
  );
}

export function getQueueAutoAddWatched(): boolean {
  ensureAutoAddWatchedHydrated();
  return autoAddWatchedEnabled;
}

export function setQueueAutoAddWatched(enabled: boolean): void {
  writeAutoAddWatched(Boolean(enabled));
}

export function getQueueItems(): QueueItem[] {
  ensureHydrated();
  return currentState.items;
}

export function replaceQueue(items: QueueItem[]): void {
  const next = normalizeState({ version: VERSION, items });
  writeState(next);
}

export function clearQueue(): void {
  writeState(EMPTY_STATE);
}

export function removeFromQueue(videoId: string): void {
  const target = normalizeString(videoId);
  if (!target) return;
  const prev = getQueueItems();
  const next = prev.filter((it) => it.videoId !== target);
  if (next.length === prev.length) return;
  replaceQueue(next);
}

export function addToQueue(input: QueueItem): void {
  const normalized = normalizeQueueItem(input);
  if (!normalized) return;

  const prev = getQueueItems();
  const next = [...prev.filter((it) => it.videoId !== normalized.videoId), normalized].slice(
    0,
    MAX_QUEUE_ITEMS,
  );
  replaceQueue(next);
}

export function playNext(input: QueueItem, currentVideoId?: string | null): void {
  const normalized = normalizeQueueItem(input);
  if (!normalized) return;

  const prev = getQueueItems();
  const without = prev.filter((it) => it.videoId !== normalized.videoId);

  const currentId = normalizeString(currentVideoId ?? "") ?? null;
  const currentIndex = currentId ? without.findIndex((it) => it.videoId === currentId) : -1;
  const insertIndex = currentIndex >= 0 ? currentIndex + 1 : 0;

  const next = [...without.slice(0, insertIndex), normalized, ...without.slice(insertIndex)].slice(
    0,
    MAX_QUEUE_ITEMS,
  );
  replaceQueue(next);
}

export function moveQueueItem(videoId: string, toIndex: number): void {
  const target = normalizeString(videoId);
  if (!target) return;

  const prev = getQueueItems();
  const fromIndex = prev.findIndex((it) => it.videoId === target);
  if (fromIndex < 0) return;

  const boundedToIndex = Math.max(0, Math.min(Math.floor(toIndex), prev.length - 1));
  if (boundedToIndex === fromIndex) return;

  const next = prev.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(boundedToIndex, 0, moved);
  replaceQueue(next);
}

export function encodeQueueIds(items: QueueItem[] | string[]): string {
  const ids: string[] = [];
  const seen = new Set<string>();

  for (const raw of items) {
    const id = normalizeString(typeof raw === "string" ? raw : raw.videoId);
    if (!id) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(encodeURIComponent(id));
    if (ids.length >= MAX_QUEUE_ITEMS) break;
  }

  return ids.join(",");
}

export function decodeQueueIds(raw: string): string[] {
  if (!raw) return [];
  const parts = raw.split(",");

  const ids: string[] = [];
  const seen = new Set<string>();

  for (const part of parts) {
    if (ids.length >= MAX_QUEUE_ITEMS) break;
    const decoded = normalizeString(decodeURIComponent(part));
    if (!decoded) continue;
    if (seen.has(decoded)) continue;
    seen.add(decoded);
    ids.push(decoded);
  }

  return ids;
}
