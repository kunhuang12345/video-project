"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { apiPath } from "@/lib/apiBasePath";

type TagBundle = {
  bundleId: string;
  title: string;
  description: string | null;
  tags: string[];
};

function parseBundles(data: unknown): TagBundle[] {
  if (!data || typeof data !== "object") return [];
  const rawItems =
    "items" in (data as Record<string, unknown>)
      ? (data as { items?: unknown }).items
      : null;
  if (!Array.isArray(rawItems)) return [];

  return rawItems.flatMap((it): TagBundle[] => {
    if (!it || typeof it !== "object") return [];
    const obj = it as Record<string, unknown>;
    const bundleId = typeof obj.bundleId === "string" ? obj.bundleId : null;
    const title = typeof obj.title === "string" ? obj.title.trim() : "";
    if (!bundleId || !title) return [];
    const description =
      typeof obj.description === "string"
        ? obj.description.trim() || null
        : obj.description === null
          ? null
          : null;
    const tags = Array.isArray(obj.tags)
      ? obj.tags.flatMap((t): string[] => (typeof t === "string" && t.trim() ? [t.trim()] : [])).slice(0, 20)
      : [];
    return [{ bundleId, title, description, tags }];
  });
}

export default function TagBundlesClient() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<TagBundle[]>([]);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(apiPath("/v1/tag-bundles"), {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });
        if (!res.ok) {
          if (res.status === 404) {
            setItems([]);
            setError("Tag bundles aren’t available yet.");
            return;
          }
          throw new Error(`Request failed: ${res.status}`);
        }
        const data = (await res.json()) as unknown;
        setItems(parseBundles(data));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load tag bundles");
        }
      } finally {
        setLoading(false);
      }
    })();
    return () => ac.abort();
  }, []);

  const empty = useMemo(() => !loading && !error && items.length === 0, [error, items.length, loading]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tag bundles</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Curated sets of tags to help you explore.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/tags"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Browse tags
          </Link>
          <Link
            href="/"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Browse videos
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className={cx("h-36", ui.skeleton)} />
          ))}
        </div>
      ) : error ? (
        <div className={cx(ui.banner.base, ui.banner.error)}>
          <div className="font-medium">Couldn’t load tag bundles</div>
          <div className="mt-1 text-muted-foreground">{error}</div>
        </div>
      ) : empty ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">No tag bundles yet</div>
          <div className="mt-1 text-sm text-muted-foreground">
            An admin can create bundles in Admin → Tag bundles.
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((b) => (
            <div key={b.bundleId} className="rounded-2xl border border-border bg-surface p-5">
              <div className="text-sm font-semibold">{b.title}</div>
              {b.description ? (
                <div className="mt-1 text-sm text-muted-foreground">{b.description}</div>
              ) : null}

              {b.tags.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {b.tags.map((t) => (
                    <Link
                      key={`${b.bundleId}:${t}`}
                      href={`/tags/${encodeURIComponent(t)}`}
                      className="rounded-full border border-border bg-surface-2 px-2 py-1 text-xs font-medium text-muted-foreground transition hover:border-muted-foreground/40 hover:text-foreground"
                    >
                      #{t}
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="mt-4 text-xs text-muted-foreground">No tags in this bundle.</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

