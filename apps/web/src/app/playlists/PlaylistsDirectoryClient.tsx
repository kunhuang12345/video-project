"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useMemo, useRef } from "react";

import GroupCard from "@/app/_components/GroupCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useHybridList } from "@/lib/hybridList";
import { extractGroupItems, type GroupListItem } from "@/lib/groupModels";

function buildQueryString(params: Record<string, string | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (!v) continue;
    sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export default function PlaylistsDirectoryClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const q = (searchParams.get("q") ?? "").trim();

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    return params.toString();
  }, [q]);

  const list = useHybridList<GroupListItem>({
    enabled: true,
    key: `playlists:${q}`,
    endpoint: "/v1/groups",
    baseQuery,
    pageSize: 24,
    maxLimit: 200,
    notFoundMessage: "Playlists aren’t available yet.",
    extractItems: extractGroupItems,
  });

  const inputRef = useRef<HTMLInputElement | null>(null);

  const onApplyQ = useCallback(
    (nextQ: string) => {
      const trimmed = nextQ.trim();
      router.replace(`/playlists${buildQueryString({ q: trimmed ? trimmed : null })}`);
    },
    [router],
  );

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      onApplyQ(inputRef.current?.value ?? "");
    },
    [onApplyQ],
  );

  const empty = useMemo(
    () => !list.loading && !list.error && list.items.length === 0,
    [list.error, list.items.length, list.loading],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Playlists</h1>
          <p className="mt-1 text-sm text-muted-foreground">Public playlists only.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/explore" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Explore
          </Link>
          <Link href="/" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Browse
          </Link>
        </div>
      </div>

      <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
        <input
          key={q}
          ref={inputRef}
          defaultValue={q}
          placeholder="Search playlists…"
          className={cx(ui.control.base, "w-full max-w-md")}
        />
        <button type="submit" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
          Search
        </button>
        {q ? (
          <button
            type="button"
            onClick={() => onApplyQ("")}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Clear
          </button>
        ) : null}
      </form>

      {list.loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className={cx("h-56", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <div className={cx(ui.banner.base, ui.banner.error)}>
          <div className="font-medium">Playlists unavailable</div>
          <div className="mt-1 text-muted-foreground">{list.error}</div>
        </div>
      ) : empty ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">No playlists</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Try a different search.
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {list.items.map((g) => (
              <GroupCard
                key={g.groupId}
                group={g}
                href={`/playlists/${encodeURIComponent(g.groupId)}`}
                highlightQuery={q || undefined}
              />
            ))}
          </div>

          {list.hasMore ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={list.loadMore}
                disabled={list.loadingMore}
                className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
              >
                {list.loadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

