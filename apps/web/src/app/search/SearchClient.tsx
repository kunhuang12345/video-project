"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import VideoFiltersPanel from "@/app/_components/VideoFiltersPanel";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem, type GroupVisibility } from "@/lib/groupModels";
import { useHybridList } from "@/lib/hybridList";
import type { VideoSort } from "@/lib/p5Discoverability";
import {
  clearSavedSearches,
  removeSavedSearch,
  renameSavedSearch,
  saveSearch,
  setSavedSearchPinned,
  useSavedSearches,
} from "@/lib/savedSearches";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import {
  buildVideoFiltersBaseQuery,
  buildVideoFiltersQueryString,
  type DurationFilter,
  type UploadedFilter,
} from "@/lib/videoFilters";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

const MAX_LIMIT = 100;
const BULK_SAVE_LIMIT = 25;
const BULK_SAVE_CONCURRENCY = 5;

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function buildSearchHref(params: {
  q: string;
  sort: VideoSort;
  duration: DurationFilter;
  uploaded: UploadedFilter;
  unwatched: boolean;
}): string {
  return `/search${buildVideoFiltersQueryString(params)}`;
}

export default function SearchClient({
  initialQuery,
  initialUnwatched,
  initialSort,
  initialDuration,
  initialUploaded,
}: {
  initialQuery: string;
  initialUnwatched: boolean;
  initialSort: VideoSort;
  initialDuration: DurationFilter;
  initialUploaded: UploadedFilter;
}) {
  const router = useRouter();
  const { toast } = useToast();

  const q = initialQuery.trim();
  const sort = initialSort;
  const duration = initialDuration;
  const uploaded = initialUploaded;
  const unwatched = initialUnwatched;

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    queueMicrotask(() => {
      setToken(getStoredAuthToken());
    });
  }, []);

  const [input, setInput] = useState(initialQuery);

  const currentHref = useMemo(
    () => buildSearchHref({ q, sort, duration, uploaded, unwatched }),
    [duration, q, sort, uploaded, unwatched],
  );

  const savedSearches = useSavedSearches();
  const currentSaved = useMemo(
    () => savedSearches.some((it) => it.href === currentHref),
    [currentHref, savedSearches],
  );
  const pinnedSearches = useMemo(() => savedSearches.filter((it) => Boolean(it.pinnedAt)), [savedSearches]);

  const [renamingHref, setRenamingHref] = useState<string | null>(null);
  const [renamingLabel, setRenamingLabel] = useState("");

  const searchEnabled = Boolean(q) && (!unwatched || Boolean(authHeader));
  const baseQuery = useMemo(
    () =>
      buildVideoFiltersBaseQuery({
        q,
        sort,
        duration,
        uploaded,
        unwatched: unwatched && Boolean(authHeader),
      }),
    [authHeader, duration, q, sort, uploaded, unwatched],
  );

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
  }, []);

  const videoList = useHybridList<VideoListItem>({
    enabled: searchEnabled,
    key: `search:${q}:${sort}:${duration}:${uploaded}:${unwatched}:${Boolean(authHeader)}`,
    endpoint: "/v1/videos",
    baseQuery,
    pageSize: 24,
    maxLimit: MAX_LIMIT,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized,
    extractItems: extractVideoItems,
    notFoundMessage: "Search isn’t available yet.",
  });

  const [saveAllOpen, setSaveAllOpen] = useState(false);
  const [myGroups, setMyGroups] = useState<GroupListItem[]>([]);
  const [myGroupsLoading, setMyGroupsLoading] = useState(false);
  const [myGroupsError, setMyGroupsError] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [createGroupName, setCreateGroupName] = useState("");
  const [createGroupVisibility, setCreateGroupVisibility] = useState<GroupVisibility>("private");
  const [createGroupBusy, setCreateGroupBusy] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const [bulkSummary, setBulkSummary] = useState<{
    added: number;
    skipped: number;
    failed: number;
    canceled: boolean;
  } | null>(null);
  const bulkAbortRef = useRef<AbortController | null>(null);

  const [selectedGroupVideoIds, setSelectedGroupVideoIds] = useState<string[]>([]);
  const [selectedGroupVideosLoading, setSelectedGroupVideosLoading] = useState(false);
  const [selectedGroupVideosError, setSelectedGroupVideosError] = useState<string | null>(null);

  const openSaveAll = useCallback(() => {
    const stored = token ?? getStoredAuthToken();
    if (!stored) {
      router.push(loginHref(currentHref));
      return;
    }
    setToken(stored);
    setSaveAllOpen(true);
  }, [currentHref, router, token]);

  const closeSaveAll = useCallback(() => {
    if (bulkBusy || createGroupBusy) return;
    setSaveAllOpen(false);
    setMyGroups([]);
    setMyGroupsError(null);
    setSelectedGroupId("");
    setCreateGroupName("");
    setCreateGroupVisibility("private");
    setBulkProgress(null);
    setBulkSummary(null);
    setSelectedGroupVideoIds([]);
    setSelectedGroupVideosError(null);
  }, [bulkBusy, createGroupBusy]);

  useEffect(() => {
    setInput(q);
  }, [q]);

  useEffect(() => {
    if (!saveAllOpen) return;
    if (!authHeader) return;

    const ac = new AbortController();
    (async () => {
      try {
        setMyGroups([]);
        setMyGroupsError(null);
        setMyGroupsLoading(true);

        const res = await fetch(apiPath("/v1/me/groups?limit=100"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          setSaveAllOpen(false);
          router.push(loginHref(currentHref));
          return;
        }

        if (!res.ok) throw new Error(`Load failed: ${res.status}`);
        setMyGroups(extractGroupItems((await res.json()) as unknown));
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setMyGroupsError((e as Error).message || "Failed to load playlists");
      } finally {
        setMyGroupsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, currentHref, router, saveAllOpen]);

  useEffect(() => {
    if (!saveAllOpen) return;
    if (!authHeader) return;
    if (!selectedGroupId) {
      setSelectedGroupVideoIds([]);
      setSelectedGroupVideosError(null);
      setSelectedGroupVideosLoading(false);
      return;
    }

    const ac = new AbortController();
    (async () => {
      try {
        setSelectedGroupVideosLoading(true);
        setSelectedGroupVideosError(null);
        setSelectedGroupVideoIds([]);

        const res = await fetch(
          apiPath(`/v1/me/groups/${encodeURIComponent(selectedGroupId)}/videos?limit=100`),
          {
            signal: ac.signal,
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          setSaveAllOpen(false);
          router.push(loginHref(currentHref));
          return;
        }

        if (res.status === 404) {
          setSelectedGroupVideosError("Playlist contents aren’t available yet.");
          return;
        }

        if (!res.ok) throw new Error(`Load playlist failed: ${res.status}`);

        const data = (await res.json()) as unknown;
        setSelectedGroupVideoIds(extractVideoItems(data).map((v) => v.videoId));
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setSelectedGroupVideosError((e as Error).message || "Failed to load playlist");
      } finally {
        setSelectedGroupVideosLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, currentHref, router, saveAllOpen, selectedGroupId]);

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const nextQ = input.trim();
      if (!nextQ) {
        router.push("/search");
        return;
      }
      router.push(buildSearchHref({ q: nextQ, sort, duration, uploaded, unwatched }));
    },
    [duration, input, router, sort, uploaded, unwatched],
  );

  const content = useMemo(() => {
    if (!q) {
      return (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Search videos</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Enter a keyword to search published videos by title or description.
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <VideoFiltersPanel
          sort={sort}
          duration={duration}
          uploaded={uploaded}
          unwatched={unwatched}
          onChange={(next) => {
            if (next.unwatched && !authHeader) {
              router.push(
                loginHref(
                  buildSearchHref({
                    q,
                    sort: next.sort,
                    duration: next.duration,
                    uploaded: next.uploaded,
                    unwatched: true,
                  }),
                ),
              );
              return;
            }
            router.push(
              buildSearchHref({
                q,
                sort: next.sort,
                duration: next.duration,
                uploaded: next.uploaded,
                unwatched: next.unwatched,
              }),
            );
          }}
        />

        {unwatched && !authHeader ? (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">Log in to filter unwatched</div>
            <div className="mt-1 text-sm text-muted-foreground">
              Unwatched-only search requires an account.
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link
                href={loginHref(currentHref)}
                className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
              >
                Log in
              </Link>
              <button
                type="button"
                onClick={() => router.push(buildSearchHref({ q, sort, duration, uploaded, unwatched: false }))}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                Show all
              </button>
            </div>
          </div>
        ) : videoList.loading && videoList.items.length === 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className={cx("h-56", ui.skeleton)} />
            ))}
          </div>
        ) : videoList.error ? (
          <div className={cx(ui.banner.base, ui.banner.error)}>
            <div className="text-sm font-medium">Couldn’t search</div>
            <div className="mt-1 text-sm text-muted-foreground">{videoList.error}</div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => location.reload()}
                className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
              >
                Reload
              </button>
              <Link href="/" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
                Back
              </Link>
            </div>
          </div>
        ) : videoList.items.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">{unwatched ? "No unwatched results" : "No results"}</div>
            <div className="mt-1 text-sm text-muted-foreground">
              {unwatched ? (
                <>
                  No unwatched videos matched <span className="text-foreground">{q}</span>.
                </>
              ) : (
                <>
                  No published videos matched <span className="text-foreground">{q}</span>.
                </>
              )}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href="/" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
                Back to Browse
              </Link>
              <button
                type="button"
                onClick={() => router.push("/search")}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                Clear search
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={openSaveAll}
                disabled={videoList.items.length === 0}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                Save results to playlist
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {videoList.items.map((v) => (
                <VideoCard
                  key={v.videoId}
                  video={v}
                  href={`/watch/${encodeURIComponent(v.videoId)}`}
                  showStatus={false}
                />
              ))}
            </div>

            {videoList.hasMore ? (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={videoList.loadMore}
                  disabled={videoList.loadingMore}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
                >
                  {videoList.loadingMore ? "Loading…" : "Load more"}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    );
  }, [
    authHeader,
    currentHref,
    duration,
    openSaveAll,
    q,
    router,
    sort,
    uploaded,
    unwatched,
    videoList.error,
    videoList.hasMore,
    videoList.items,
    videoList.loading,
    videoList.loadingMore,
    videoList.loadMore,
  ]);

  const bulkCandidates = useMemo(
    () => videoList.items.slice(0, BULK_SAVE_LIMIT),
    [videoList.items],
  );

  const selectedGroupVideoIdSet = useMemo(
    () => new Set(selectedGroupVideoIds),
    [selectedGroupVideoIds],
  );

  const bulkUniqueCandidates = useMemo(() => {
    const seen = new Set<string>();
    const out: VideoListItem[] = [];
    for (const it of bulkCandidates) {
      const id = it.videoId;
      if (!id) continue;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(it);
    }
    return out;
  }, [bulkCandidates]);

  const bulkDuplicatesCount = useMemo(
    () => Math.max(0, bulkCandidates.length - bulkUniqueCandidates.length),
    [bulkCandidates.length, bulkUniqueCandidates.length],
  );

  const bulkAlreadyInPlaylistCount = useMemo(() => {
    if (!selectedGroupId) return 0;
    if (bulkUniqueCandidates.length === 0) return 0;
    let n = 0;
    for (const it of bulkUniqueCandidates) {
      if (selectedGroupVideoIdSet.has(it.videoId)) n += 1;
    }
    return n;
  }, [bulkUniqueCandidates, selectedGroupId, selectedGroupVideoIdSet]);

  const bulkToAddCandidates = useMemo(() => {
    if (!selectedGroupId) return bulkUniqueCandidates;
    if (selectedGroupVideoIdSet.size === 0) return bulkUniqueCandidates;
    return bulkUniqueCandidates.filter((it) => !selectedGroupVideoIdSet.has(it.videoId));
  }, [bulkUniqueCandidates, selectedGroupId, selectedGroupVideoIdSet]);

  const onCreateGroup = useCallback(async () => {
    if (!authHeader) return;

    const name = createGroupName.trim();
    if (!name) {
      toast({ variant: "error", title: "Playlist name is required." });
      return;
    }
    if (name.length > 200) {
      toast({ variant: "error", title: "Playlist name is too long." });
      return;
    }

    setCreateGroupBusy(true);
    try {
      const res = await fetch(apiPath("/v1/me/groups"), {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ name, visibility: createGroupVisibility }),
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        setSaveAllOpen(false);
        router.push(loginHref(currentHref));
        return;
      }

      if (!res.ok) throw new Error(`Create failed: ${res.status}`);

      const created = (await res.json().catch(() => null)) as
        | { groupId?: unknown; name?: unknown; visibility?: unknown }
        | null;
      const groupId = created && typeof created.groupId === "string" ? created.groupId : null;
      if (!groupId) throw new Error("Create failed: missing groupId");

      const groupName =
        created && typeof created.name === "string" && created.name.trim()
          ? created.name.trim()
          : name;

      const nextGroup: GroupListItem = { groupId, name: groupName, visibility: createGroupVisibility };
      setMyGroups((prev) => [nextGroup, ...prev.filter((g) => g.groupId !== groupId)]);
      setSelectedGroupId(groupId);
      setCreateGroupName("");
      setCreateGroupVisibility("private");
      toast({ variant: "success", title: "Playlist created." });
    } catch (e) {
      toast({
        variant: "error",
        title: "Create playlist failed.",
        description: (e as Error).message || "Request failed",
      });
    } finally {
      setCreateGroupBusy(false);
    }
  }, [authHeader, createGroupName, createGroupVisibility, currentHref, router, toast]);

  const onSaveAllToPlaylist = useCallback(async () => {
    if (!authHeader) return;
    if (!selectedGroupId) {
      toast({ variant: "error", title: "Choose a playlist first." });
      return;
    }
    if (bulkBusy) return;

    const candidates: VideoListItem[] = bulkToAddCandidates;
    if (candidates.length === 0) {
      toast({ variant: "error", title: "No results to save." });
      return;
    }

    setBulkBusy(true);
    setBulkSummary(null);
    setBulkProgress({ done: 0, total: candidates.length });

    const abortController = new AbortController();
    bulkAbortRef.current = abortController;

    const queue = [...candidates];
    let added = 0;
    let skipped = 0;
    let failed = 0;
    let unauthorized = false;
    let blockedReason: string | null = null;
    let canceled = false;

    try {
      const workers = Array.from({ length: Math.min(BULK_SAVE_CONCURRENCY, queue.length) }).map(
        async () => {
          while (queue.length > 0) {
            const next = queue.shift();
            if (!next) return;

            if (unauthorized || blockedReason) return;
            if (abortController.signal.aborted) {
              canceled = true;
              return;
            }

            try {
              const res = await fetch(
                apiPath(
                  `/v1/me/groups/${encodeURIComponent(selectedGroupId)}/videos/${encodeURIComponent(next.videoId)}`,
                ),
                {
                  method: "PUT",
                  headers: { accept: "application/json", Authorization: authHeader },
                  signal: abortController.signal,
                },
              );

              if (res.status === 401 || res.status === 403) {
                unauthorized = true;
                return;
              }

              if (res.status === 404) {
                blockedReason = "Saving to playlists isn’t available yet.";
                return;
              }

              if (res.status === 409) {
                skipped += 1;
              } else if (!res.ok) {
                failed += 1;
              } else {
                added += 1;
              }
            } catch {
              if (abortController.signal.aborted) {
                canceled = true;
                return;
              }
              failed += 1;
            } finally {
              setBulkProgress((prev) => {
                if (!prev) return prev;
                const done = Math.min(prev.total, prev.done + 1);
                return { ...prev, done };
              });
            }
          }
        },
      );

      await Promise.all(workers);
    } finally {
      setBulkBusy(false);
      bulkAbortRef.current = null;
    }

    if (unauthorized) {
      clearStoredAuthToken();
      setToken(null);
      setSaveAllOpen(false);
      toast({ variant: "error", title: "Session expired." });
      router.push(loginHref(currentHref));
      return;
    }

    if (blockedReason) {
      toast({ variant: "error", title: "Save blocked.", description: blockedReason });
      return;
    }

    setBulkProgress(null);

    const summaryParts = [
      added ? `${added} added` : null,
      skipped ? `${skipped} skipped` : null,
      failed ? `${failed} failed` : null,
    ].filter(Boolean);

    setBulkSummary({ added, skipped, failed, canceled });

    const savedCount = Math.min(BULK_SAVE_LIMIT, bulkCandidates.length);
    toast({
      variant: failed > 0 ? "info" : "success",
      title: canceled ? "Bulk save canceled." : `Saved ${savedCount} result${savedCount === 1 ? "" : "s"}.`,
      description: summaryParts.length > 0 ? summaryParts.join(" · ") : undefined,
    });
  }, [authHeader, bulkBusy, bulkCandidates.length, bulkToAddCandidates, currentHref, router, selectedGroupId, toast]);

  const onCancelBulk = useCallback(() => {
    const ac = bulkAbortRef.current;
    if (!ac) return;
    ac.abort();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Search</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Published videos only. Shareable URL via <code className="text-foreground">q</code>.
          </p>
        </div>
        <Link
          href="/upload"
          className="inline-flex items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Upload MP4
        </Link>
      </div>

      {pinnedSearches.length > 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Pinned searches</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {pinnedSearches.map((it) => (
              <Link
                key={it.href}
                href={it.href}
                className="rounded-full border border-border bg-surface-2 px-3 py-1.5 text-sm font-medium text-foreground transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {it.label || it.href}
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Search by title or description…"
          className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <button
          type="submit"
          className="shrink-0 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Search
        </button>
      </form>

      <div className="rounded-2xl border border-border bg-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="text-sm font-medium">Saved searches (this device)</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Saves the current search URL so you can re-run it later.
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                if (!q) {
                  toast({ variant: "error", title: "Enter a query first." });
                  return;
                }
                if (currentSaved) {
                  removeSavedSearch(currentHref);
                  toast({ variant: "info", title: "Removed saved search." });
                  return;
                }
                saveSearch({ href: currentHref, label: q });
                toast({ variant: "success", title: "Saved search." });
              }}
              className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {currentSaved ? "Saved ✓" : "Save search"}
            </button>
            <button
              type="button"
              onClick={() => {
                clearSavedSearches();
                toast({ variant: "info", title: "Cleared saved searches." });
              }}
              disabled={savedSearches.length === 0}
              className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              Clear all
            </button>
          </div>
        </div>

        {savedSearches.length === 0 ? (
          <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
            No saved searches yet.
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {savedSearches.map((it) => (
              <div
                key={it.href}
                className="flex flex-col gap-2 rounded-xl border border-border bg-surface-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                {renamingHref === it.href ? (
                  <form
                    className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!renamingLabel.trim()) {
                        toast({ variant: "error", title: "Enter a name." });
                        return;
                      }
                      renameSavedSearch(it.href, renamingLabel);
                      toast({ variant: "success", title: "Renamed saved search." });
                      setRenamingHref(null);
                      setRenamingLabel("");
                    }}
                  >
                    <input
                      value={renamingLabel}
                      onChange={(e) => setRenamingLabel(e.target.value)}
                      className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      placeholder="Saved search name…"
                      autoFocus
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingHref(null);
                          setRenamingLabel("");
                        }}
                        className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <Link
                    href={it.href}
                    className="min-w-0 text-sm font-medium text-foreground underline underline-offset-4 hover:text-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {it.label || it.href}
                  </Link>
                )}
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextPinned = !it.pinnedAt;
                      setSavedSearchPinned(it.href, nextPinned);
                      toast({ variant: "success", title: nextPinned ? "Pinned saved search." : "Unpinned saved search." });
                    }}
                    className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {it.pinnedAt ? "Unpin" : "Pin"}
                  </button>
                  <Link
                    href={it.href}
                    className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Run
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingHref(it.href);
                      setRenamingLabel(it.label || "");
                    }}
                    className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (renamingHref === it.href) {
                        setRenamingHref(null);
                        setRenamingLabel("");
                      }
                      removeSavedSearch(it.href);
                      toast({ variant: "info", title: "Removed saved search." });
                    }}
                    className="rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {saveAllOpen ? (
        <div className="fixed inset-0 z-40 bg-black/40 p-4" role="presentation" onClick={closeSaveAll}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Save results to playlist"
            className="mx-auto w-full max-w-lg rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
	          <div className="flex items-start justify-between gap-3">
	            <div>
	              <div className="text-sm font-semibold">Save results to playlist</div>
	              <div className="mt-1 text-xs text-muted-foreground">
	                Saves the first {Math.min(BULK_SAVE_LIMIT, videoList.items.length)} result
	                {videoList.items.length === 1 ? "" : "s"} to one playlist.
	              </div>
	            </div>
              <button
                type="button"
                onClick={closeSaveAll}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Close
              </button>
            </div>

            {!authHeader ? (
              <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4">
                <div className="text-sm font-medium">Log in to save results</div>
                <div className="mt-1 text-sm text-muted-foreground">This action requires an account.</div>
                <div className="mt-4 flex justify-end">
                  <Link href={loginHref(currentHref)} className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
                    Log in
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {myGroupsLoading ? (
                  <div className="space-y-2">
                    <div className={cx("h-10", ui.skeleton)} />
                    <div className={cx("h-10", ui.skeleton)} />
                  </div>
                ) : myGroupsError ? (
                  <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                    Couldn’t load your playlists. {myGroupsError}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-muted-foreground" htmlFor="bulk-save-playlist">
                      Playlist
                    </label>
                    <select
                      id="bulk-save-playlist"
                      value={selectedGroupId}
                      onChange={(e) => setSelectedGroupId(e.target.value)}
                      className={cx(ui.control.base, "h-10")}
                      disabled={bulkBusy || createGroupBusy}
                    >
                      <option value="" disabled>
                        Choose a playlist…
                      </option>
                      {myGroups.map((g) => (
                        <option key={g.groupId} value={g.groupId}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                    {myGroups.length === 0 ? (
                      <div className="text-xs text-muted-foreground">No playlists yet — create one below.</div>
                    ) : null}
                  </div>
                )}

                <div className="rounded-xl border border-border bg-surface-2 p-3">
                  <div className="text-xs font-medium text-muted-foreground">Create playlist</div>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <input
                      value={createGroupName}
                      onChange={(e) => setCreateGroupName(e.target.value)}
                      placeholder="New playlist name"
                      className={cx(ui.control.base, "flex-1")}
                      disabled={createGroupBusy || bulkBusy}
                    />
                    <select
                      value={createGroupVisibility}
                      onChange={(e) => setCreateGroupVisibility(e.target.value as GroupVisibility)}
                      className={cx(ui.control.base, "sm:w-40")}
                      disabled={createGroupBusy || bulkBusy}
                      aria-label="Playlist visibility"
                    >
                      <option value="private">Private</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="public">Public</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void onCreateGroup()}
                      disabled={createGroupBusy || bulkBusy}
                      className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                    >
                      {createGroupBusy ? "Creating…" : "Create"}
                    </button>
                  </div>
                </div>

                {bulkProgress ? (
                  <div className="text-xs text-muted-foreground">
                    Saving… {bulkProgress.done}/{bulkProgress.total}
                  </div>
                ) : null}

                {!bulkBusy && bulkSummary ? (
                  <div className="text-xs text-muted-foreground">
                    Summary: {bulkSummary.added} added · {bulkSummary.skipped} skipped · {bulkSummary.failed} failed{bulkSummary.canceled ? " · canceled" : ""}
                  </div>
                ) : null}

                <div className="flex justify-end gap-2">
                  {bulkBusy ? (
                    <button
                      type="button"
                      onClick={onCancelBulk}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                    >
                      Cancel
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void onSaveAllToPlaylist()}
                    disabled={!selectedGroupId || bulkBusy || createGroupBusy || bulkToAddCandidates.length === 0}
                    className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                  >
                    {bulkBusy ? "Saving…" : "Save"}
                  </button>
                </div>

                <div className="text-xs text-muted-foreground">
                  Preview: {bulkToAddCandidates.length} to add{bulkDuplicatesCount ? ` · ${bulkDuplicatesCount} duplicate${bulkDuplicatesCount === 1 ? "" : "s"} removed` : ""}
                  {bulkAlreadyInPlaylistCount ? ` · ${bulkAlreadyInPlaylistCount} already in playlist` : ""}
                  {selectedGroupVideosLoading ? " · checking playlist…" : ""}
                  {selectedGroupVideosError ? ` · ${selectedGroupVideosError}` : ""}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {content}
    </div>
  );
}
