"use client";

import { useSyncExternalStore } from "react";

export type SavedSearchItem = {
  href: string;
  label: string;
  savedAt: string;
  pinnedAt?: string | null;
};

type SavedSearchesStateV1 = {
  version: 1;
  items: Array<Pick<SavedSearchItem, "href" | "label" | "savedAt">>;
};

type SavedSearchesStateV2 = {
  version: 2;
  items: SavedSearchItem[];
};

const STORAGE_KEY = "vedio.savedSearches.v1";
const SAVED_SEARCHES_EVENT = "vedio:saved-searches-changed";
const VERSION = 2 as const;
const MAX_ITEMS = 20;

const EMPTY_STATE: SavedSearchesStateV2 = { version: VERSION, items: [] };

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

function normalizeOptionalString(value: unknown): string | null {
  if (value == null) return null;
  return normalizeString(value);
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
  const pinnedAt = normalizeOptionalString(raw.pinnedAt);
  return { href, label, savedAt, pinnedAt };
}

function sortItems(items: SavedSearchItem[]): SavedSearchItem[] {
  const toTime = (raw: string | null | undefined): number => {
    if (!raw) return 0;
    const t = Date.parse(raw);
    return Number.isFinite(t) ? t : 0;
  };

  return [...items].sort((a, b) => {
    const ap = toTime(a.pinnedAt);
    const bp = toTime(b.pinnedAt);
    if (ap !== bp) return bp - ap;

    const as = toTime(a.savedAt);
    const bs = toTime(b.savedAt);
    if (as !== bs) return bs - as;

    return a.href.localeCompare(b.href);
  });
}

function normalizeState(value: unknown): SavedSearchesStateV2 {
  if (!value || typeof value !== "object") return EMPTY_STATE;
  const raw = value as Record<string, unknown>;

  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];

  if (raw.version === 1) {
    const out: SavedSearchItem[] = [];
    const seen = new Set<string>();

    for (const it of itemsRaw) {
      const item = normalizeItem(it);
      if (!item) continue;
      if (seen.has(item.href)) continue;
      seen.add(item.href);
      out.push({ ...item, pinnedAt: null });
      if (out.length >= MAX_ITEMS) break;
    }

    return { version: VERSION, items: sortItems(out) };
  }

  if (raw.version === VERSION) {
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

    return { version: VERSION, items: sortItems(out) };
  }

  return EMPTY_STATE;
}

let hydrated = false;
let currentState: SavedSearchesStateV2 = EMPTY_STATE;

function readStateFromStorage(): SavedSearchesStateV2 {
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

function writeState(next: SavedSearchesStateV2): void {
  if (typeof window === "undefined") return;
  currentState = { version: VERSION, items: sortItems(next.items).slice(0, MAX_ITEMS) };

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(currentState));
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

function getSnapshot(): SavedSearchesStateV2 {
  ensureHydrated();
  return currentState;
}

function getServerSnapshot(): SavedSearchesStateV2 {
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

export function renameSavedSearch(href: string, label: string): void {
  const normalizedHref = normalizeHref(href);
  const normalizedLabel = normalizeString(label);
  if (!normalizedHref || !normalizedLabel) return;

  const prev = getSavedSearches();
  const next = prev.map((it) => (it.href === normalizedHref ? { ...it, label: normalizedLabel } : it));
  writeState({ version: VERSION, items: next });
}

export function setSavedSearchPinned(href: string, pinned: boolean): void {
  const normalized = normalizeHref(href);
  if (!normalized) return;

  const prev = getSavedSearches();
  const now = new Date().toISOString();

  const next = prev.map((it) => {
    if (it.href !== normalized) return it;
    const pinnedAt = pinned ? now : null;
    if ((it.pinnedAt ?? null) === pinnedAt) return it;
    return { ...it, pinnedAt };
  });

  writeState({ version: VERSION, items: next });
}

export function saveSearch(input: { href: string; label?: string | null; savedAt?: string }): void {
  const href = normalizeHref(input.href);
  if (!href) return;

  const label = normalizeString(input.label) ?? href;
  const savedAt = normalizeString(input.savedAt) ?? new Date().toISOString();

  const prev = getSavedSearches();
  const existing = prev.find((it) => it.href === href);
  const pinnedAt = existing?.pinnedAt ?? null;

  const next: SavedSearchItem[] = [
    { href, label: existing?.label ?? label, savedAt, pinnedAt },
    ...prev.filter((it) => it.href !== href),
  ].slice(0, MAX_ITEMS);
  writeState({ version: VERSION, items: next });
}
