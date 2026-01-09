"use client";

import { useSyncExternalStore } from "react";

export type SavedSearchItem = {
  href: string;
  label: string;
  savedAt: string;
};

type SavedSearchesStateV1 = {
  version: 1;
  items: SavedSearchItem[];
};

const STORAGE_KEY = "vedio.savedSearches.v1";
const SAVED_SEARCHES_EVENT = "vedio:saved-searches-changed";
const VERSION = 1 as const;
const MAX_ITEMS = 20;

const EMPTY_STATE: SavedSearchesStateV1 = { version: VERSION, items: [] };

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

function normalizeHref(value: unknown): string | null {
  const raw = normalizeString(value);
  if (!raw) return null;
  if (!raw.startsWith("/")) return null;
  if (raw.startsWith("//")) return null;
  return raw;
}

function normalizeItem(value: unknown): SavedSearchItem | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const href = normalizeHref(raw.href);
  if (!href) return null;
  const label = normalizeString(raw.label) ?? href;
  const savedAt = normalizeString(raw.savedAt) ?? new Date().toISOString();
  return { href, label, savedAt };
}

function normalizeState(value: unknown): SavedSearchesStateV1 {
  if (!value || typeof value !== "object") return EMPTY_STATE;
  const raw = value as Record<string, unknown>;
  if (raw.version !== VERSION) return EMPTY_STATE;

  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  const out: SavedSearchItem[] = [];
  const seen = new Set<string>();

  for (const it of itemsRaw) {
    const item = normalizeItem(it);
    if (!item) continue;
    if (seen.has(item.href)) continue;
    seen.add(item.href);
    out.push(item);
    if (out.length >= MAX_ITEMS) break;
  }

  return { version: VERSION, items: out };
}

let hydrated = false;
let currentState: SavedSearchesStateV1 = EMPTY_STATE;

function readStateFromStorage(): SavedSearchesStateV1 {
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

function writeState(next: SavedSearchesStateV1): void {
  if (typeof window === "undefined") return;
  currentState = next;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }

  try {
    window.dispatchEvent(new Event(SAVED_SEARCHES_EVENT));
  } catch {
    // ignore
  }
}

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const onSaved = () => callback();
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    currentState = readStateFromStorage();
    callback();
  };

  window.addEventListener(SAVED_SEARCHES_EVENT, onSaved);
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener(SAVED_SEARCHES_EVENT, onSaved);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): SavedSearchesStateV1 {
  ensureHydrated();
  return currentState;
}

function getServerSnapshot(): SavedSearchesStateV1 {
  return EMPTY_STATE;
}

export function useSavedSearches(): SavedSearchItem[] {
  return useSyncExternalStore(
    subscribe,
    () => getSnapshot().items,
    () => getServerSnapshot().items,
  );
}

export function getSavedSearches(): SavedSearchItem[] {
  ensureHydrated();
  return currentState.items;
}

export function isSearchSaved(href: string): boolean {
  const normalized = normalizeHref(href);
  if (!normalized) return false;
  return getSavedSearches().some((it) => it.href === normalized);
}

export function clearSavedSearches(): void {
  writeState(EMPTY_STATE);
}

export function removeSavedSearch(href: string): void {
  const normalized = normalizeHref(href);
  if (!normalized) return;
  const prev = getSavedSearches();
  const next = prev.filter((it) => it.href !== normalized);
  if (next.length === prev.length) return;
  writeState({ version: VERSION, items: next });
}

export function saveSearch(input: { href: string; label?: string | null; savedAt?: string }): void {
  const href = normalizeHref(input.href);
  if (!href) return;

  const label = normalizeString(input.label) ?? href;
  const savedAt = normalizeString(input.savedAt) ?? new Date().toISOString();

  const prev = getSavedSearches();
  const next: SavedSearchItem[] = [{ href, label, savedAt }, ...prev.filter((it) => it.href !== href)].slice(
    0,
    MAX_ITEMS,
  );
  writeState({ version: VERSION, items: next });
}

