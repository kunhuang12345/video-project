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

  const limit = Math.min(pageSize * page, maxLimit);
  const baseParams = useMemo(() => new URLSearchParams(baseQuery), [baseQuery]);

  useEffect(() => {
    setItems([]);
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
  }, [onData]);

  useEffect(() => {
    if (!enabled) return;

    const isCursor = cursorSupportedRef.current === true;
    const ac = new AbortController();

    (async () => {
      try {
        if ((isCursor && cursor) || (!isCursor && page > 1)) {
          setLoadingMore(true);
        } else {
          setLoading(true);
        }
        setError(null);

        const params = new URLSearchParams(baseParams);
        params.set("limit", isCursor ? String(pageSize) : String(limit));
        if (isCursor && cursor) params.set("cursor", cursor);

        const res = await fetch(apiPath(`${endpoint}?${params.toString()}`), {
          signal: ac.signal,
          headers: { accept: "application/json", ...(headers ?? {}) },
        });

        if (res.status === 401 && onUnauthorized) {
          setItems([]);
          setNextCursor(null);
          setCursorSupported(false);
          cursorSupportedRef.current = false;
          setError(null);
          onUnauthorized();
          return;
        }

        if (res.status === 403 && onForbidden) {
          setItems([]);
          setNextCursor(null);
          setCursorSupported(false);
          cursorSupportedRef.current = false;
          setError(null);
          onForbidden();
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
        const parsed = extractItems(data);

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
    extractItems,
    headers,
    limit,
    notFoundMessage,
    onForbidden,
    onUnauthorized,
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
