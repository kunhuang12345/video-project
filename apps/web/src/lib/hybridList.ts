import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { apiPath } from "./apiBasePath";

function extractNextCursor(data: unknown): string | null | undefined {
  if (!data || typeof data !== "object") return undefined;
  const raw = data as Record<string, unknown>;
  if (!("nextCursor" in raw)) return undefined;
  return typeof raw.nextCursor === "string" || raw.nextCursor === null
    ? (raw.nextCursor as string | null)
    : undefined;
}

export function useHybridList<T>({
  enabled,
  key,
  endpoint,
  baseQuery,
  pageSize = 24,
  maxLimit = 100,
  headers,
  notFoundMessage = "Not available yet.",
  onUnauthorized,
  onForbidden,
  onData,
  extractItems,
}: {
  enabled: boolean;
  key: string;
  endpoint: string;
  baseQuery: string;
  pageSize?: number;
  maxLimit?: number;
  headers?: Record<string, string>;
  notFoundMessage?: string;
  onUnauthorized?: () => void;
  onForbidden?: () => void;
  onData?: (data: unknown) => void;
  extractItems: (data: unknown) => T[];
}) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [cursor, setCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [cursorSupported, setCursorSupported] = useState<boolean | null>(null);
  const cursorSupportedRef = useRef<boolean | null>(null);
  const onDataRef = useRef<typeof onData>(onData);
  const headersRef = useRef<typeof headers>(headers);
  const extractItemsRef = useRef(extractItems);
  const onUnauthorizedRef = useRef<typeof onUnauthorized>(onUnauthorized);
  const onForbiddenRef = useRef<typeof onForbidden>(onForbidden);
  const itemsRef = useRef<T[]>([]);

  const limit = Math.min(pageSize * page, maxLimit);
  const baseParams = useMemo(() => new URLSearchParams(baseQuery), [baseQuery]);

  useEffect(() => {
    setItems([]);
    itemsRef.current = [];
    setError(null);
    setLoading(false);
    setLoadingMore(false);
    setPage(1);
    setCursor(null);
    setNextCursor(null);
    setCursorSupported(null);
    cursorSupportedRef.current = null;
  }, [key]);

  useEffect(() => {
    onDataRef.current = onData;
    headersRef.current = headers;
    extractItemsRef.current = extractItems;
    onUnauthorizedRef.current = onUnauthorized;
    onForbiddenRef.current = onForbidden;
  }, [extractItems, headers, onData, onForbidden, onUnauthorized]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    if (!enabled) return;

    const isCursor = cursorSupportedRef.current === true;
    const ac = new AbortController();

    (async () => {
      try {
        const isPaging = (isCursor && cursor) || (!isCursor && page > 1);
        const hasItems = itemsRef.current.length > 0;

        if (isPaging) {
          setLoadingMore(true);
        } else if (!hasItems) {
          setLoading(true);
        }
        setError(null);

        const params = new URLSearchParams(baseParams);
        params.set("limit", isCursor ? String(pageSize) : String(limit));
        if (isCursor && cursor) params.set("cursor", cursor);

        const res = await fetch(apiPath(`${endpoint}?${params.toString()}`), {
          signal: ac.signal,
          headers: { accept: "application/json", ...(headersRef.current ?? {}) },
        });

        if (res.status === 401 && onUnauthorizedRef.current) {
          setItems([]);
          itemsRef.current = [];
          setNextCursor(null);
          setCursorSupported(false);
          cursorSupportedRef.current = false;
          setError(null);
          onUnauthorizedRef.current();
          return;
        }

        if (res.status === 403 && onForbiddenRef.current) {
          setItems([]);
          itemsRef.current = [];
          setNextCursor(null);
          setCursorSupported(false);
          cursorSupportedRef.current = false;
          setError(null);
          onForbiddenRef.current();
          return;
        }

        if (!res.ok) {
          if (res.status === 404) {
            setItems([]);
            setNextCursor(null);
            setCursorSupported(false);
            cursorSupportedRef.current = false;
            setError(notFoundMessage);
            return;
          }
          throw new Error(`Request failed: ${res.status}`);
        }

        const data = (await res.json()) as unknown;
        onDataRef.current?.(data);
        const next = extractNextCursor(data);
        const parsed = extractItemsRef.current(data);

        if (cursorSupportedRef.current === null) {
          const supported = next !== undefined;
          cursorSupportedRef.current = supported;
          setCursorSupported(supported);
        }

        if (isCursor && cursor) {
          setItems((prev) => [...prev, ...parsed]);
        } else {
          setItems(parsed);
        }

        setNextCursor(next ?? null);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load");
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    })();

    return () => ac.abort();
  }, [
    baseParams,
    cursor,
    enabled,
    endpoint,
    key,
    limit,
    notFoundMessage,
    page,
    pageSize,
  ]);

  const hasMore = useMemo(() => {
    if (!enabled) return false;
    if (cursorSupported) return Boolean(nextCursor);
    return items.length === limit && limit < maxLimit;
  }, [cursorSupported, enabled, items.length, limit, maxLimit, nextCursor]);

  const loadMore = useCallback(() => {
    if (!hasMore) return;
    if (cursorSupported) {
      if (!nextCursor) return;
      setCursor(nextCursor);
      return;
    }
    setPage((p) => p + 1);
  }, [cursorSupported, hasMore, nextCursor]);

  return { items, loading, loadingMore, error, hasMore, loadMore, cursorSupported };
}
