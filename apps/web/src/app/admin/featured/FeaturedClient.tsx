"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";

type FeaturedListItem = { id: string };

function parseFeaturedIds(data: unknown): { videos: FeaturedListItem[]; groups: FeaturedListItem[] } {
  if (!data || typeof data !== "object") return { videos: [], groups: [] };
  const raw = data as Record<string, unknown>;
  const videosRaw = Array.isArray(raw.videos) ? raw.videos : [];
  const groupsRaw = Array.isArray(raw.groups) ? raw.groups : [];

  const parseList = (items: unknown[], key: "videoId" | "groupId") => {
    return items
      .flatMap((it) => {
        if (!it || typeof it !== "object") return [];
        const obj = it as Record<string, unknown>;
        const rawId = obj[key];
        const id = typeof rawId === "string" ? rawId.trim() : "";
        const position = typeof obj.position === "number" ? obj.position : Number(obj.position ?? NaN);
        if (!id) return [];
        return [{ id, position }];
      })
      .filter((it) => it.id)
      .sort((a, b) => {
        if (Number.isFinite(a.position) && Number.isFinite(b.position)) return a.position - b.position;
        if (Number.isFinite(a.position)) return -1;
        if (Number.isFinite(b.position)) return 1;
        return a.id.localeCompare(b.id);
      })
      .map((it) => ({ id: it.id }));
  };

  return { videos: parseList(videosRaw, "videoId"), groups: parseList(groupsRaw, "groupId") };
}

function uniqAppend(list: FeaturedListItem[], id: string): FeaturedListItem[] {
  const nextId = id.trim();
  if (!nextId) return list;
  if (list.some((it) => it.id === nextId)) return list;
  return [...list, { id: nextId }];
}

function move(list: FeaturedListItem[], index: number, dir: -1 | 1): FeaturedListItem[] {
  const nextIdx = index + dir;
  if (index < 0 || index >= list.length) return list;
  if (nextIdx < 0 || nextIdx >= list.length) return list;
  const next = [...list];
  const tmp = next[index];
  next[index] = next[nextIdx];
  next[nextIdx] = tmp;
  return next;
}

export default function FeaturedClient() {
  const router = useRouter();
  const { toast } = useToast();

  const [token, setToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    queueMicrotask(() => {
      const stored = getStoredAuthToken();
      if (!stored) {
        setAuthChecked(true);
        router.replace("/login?next=%2Fadmin%2Ffeatured");
        return;
      }
      setToken(stored);
      setAuthChecked(true);
    });
  }, [router]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace("/login?next=%2Fadmin%2Ffeatured");
  }, [router]);

  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [videoIdDraft, setVideoIdDraft] = useState("");
  const [groupIdDraft, setGroupIdDraft] = useState("");

  const [videos, setVideos] = useState<FeaturedListItem[]>([]);
  const [groups, setGroups] = useState<FeaturedListItem[]>([]);

  const refresh = useCallback(async () => {
    if (!authHeader) return;
    setLoading(true);
    setError(null);
    setForbidden(false);

    try {
      const res = await fetch(apiPath("/v1/admin/featured"), {
        headers: { accept: "application/json", Authorization: authHeader },
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) throw new Error(`Load failed: ${res.status}`);

      const parsed = parseFeaturedIds((await res.json()) as unknown);
      setVideos(parsed.videos);
      setGroups(parsed.groups);
    } catch (e) {
      setError((e as Error).message || "Failed to load featured items");
    } finally {
      setLoading(false);
    }
  }, [authHeader, onUnauthorized]);

  useEffect(() => {
    if (!authHeader) return;
    void refresh();
  }, [authHeader, refresh]);

  const canEdit = Boolean(authHeader) && !loading && !saving && !forbidden;

  const save = useCallback(async () => {
    if (!authHeader) return;
    if (!canEdit) return;

    setSaving(true);
    setError(null);

    try {
      const body = {
        videos: videos.map((v, idx) => ({ videoId: v.id, position: idx })),
        groups: groups.map((g, idx) => ({ groupId: g.id, position: idx })),
      };

      const res = await fetch(apiPath("/v1/admin/featured"), {
        method: "PUT",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify(body),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (res.status === 403) {
        setForbidden(true);
        return;
      }

      if (res.status === 404) {
        toast({ variant: "error", title: "Some IDs not found." });
        await refresh();
        return;
      }

      if (!res.ok) throw new Error(`Save failed: ${res.status}`);

      toast({ variant: "success", title: "Featured updated." });
      await refresh();
    } catch (e) {
      const message = (e as Error).message || "Save failed";
      setError(message);
      toast({ variant: "error", title: "Save failed.", description: message, durationMs: 7_000 });
    } finally {
      setSaving(false);
    }
  }, [authHeader, canEdit, groups, onUnauthorized, refresh, toast, videos]);

  if (!authChecked) return <div className={cx("h-44", ui.skeleton)} />;
  if (!authHeader) return null;

  if (forbidden) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-6">
        <div className="text-sm font-medium">Forbidden</div>
        <div className="mt-1 text-sm text-muted-foreground">
          Your account doesn’t have admin access.
        </div>
        <div className="mt-4">
          <Link href="/" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Exit admin
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Featured</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Curate the Featured shelf shown on the homepage (published videos and non-empty groups).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Back to Admin
          </Link>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={!canEdit}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div className={cx(ui.banner.base, ui.banner.error)}>
          <div className="font-medium">Featured error</div>
          <div className="mt-1 text-muted-foreground">{error}</div>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">Videos</div>
              <div className="mt-1 text-xs text-muted-foreground">
                Only published videos are allowed.
              </div>
            </div>
            <div className="text-xs text-muted-foreground">{videos.length} items</div>
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              value={videoIdDraft}
              onChange={(e) => setVideoIdDraft(e.target.value)}
              placeholder="Video UUID…"
              className={cx(ui.control.base, "h-10 sm:flex-1")}
              disabled={!canEdit}
            />
            <button
              type="button"
              onClick={() => {
                const id = videoIdDraft.trim();
                if (!id) return;
                setVideos((prev) => uniqAppend(prev, id));
                setVideoIdDraft("");
              }}
              disabled={!canEdit}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Add
            </button>
          </div>

          <div className="mt-4 space-y-2">
            {videos.length === 0 ? (
              <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                No featured videos yet.
              </div>
            ) : (
              videos.map((it, idx) => (
                <div
                  key={it.id}
                  className="flex flex-col gap-2 rounded-xl border border-border bg-surface-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-foreground">{it.id}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      <Link
                        href={`/watch/${encodeURIComponent(it.id)}`}
                        className="underline underline-offset-4 hover:text-foreground"
                      >
                        Open
                      </Link>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setVideos((prev) => move(prev, idx, -1))}
                      disabled={!canEdit || idx === 0}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideos((prev) => move(prev, idx, 1))}
                      disabled={!canEdit || idx === videos.length - 1}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideos((prev) => prev.filter((v) => v.id !== it.id))}
                      disabled={!canEdit}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">Groups</div>
              <div className="mt-1 text-xs text-muted-foreground">
                Groups must contain at least one published video.
              </div>
            </div>
            <div className="text-xs text-muted-foreground">{groups.length} items</div>
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              value={groupIdDraft}
              onChange={(e) => setGroupIdDraft(e.target.value)}
              placeholder="Group UUID…"
              className={cx(ui.control.base, "h-10 sm:flex-1")}
              disabled={!canEdit}
            />
            <button
              type="button"
              onClick={() => {
                const id = groupIdDraft.trim();
                if (!id) return;
                setGroups((prev) => uniqAppend(prev, id));
                setGroupIdDraft("");
              }}
              disabled={!canEdit}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Add
            </button>
          </div>

          <div className="mt-4 space-y-2">
            {groups.length === 0 ? (
              <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                No featured groups yet.
              </div>
            ) : (
              groups.map((it, idx) => (
                <div
                  key={it.id}
                  className="flex flex-col gap-2 rounded-xl border border-border bg-surface-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-foreground">{it.id}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      <Link
                        href={`/playlists/${encodeURIComponent(it.id)}`}
                        className="underline underline-offset-4 hover:text-foreground"
                      >
                        Open
                      </Link>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setGroups((prev) => move(prev, idx, -1))}
                      disabled={!canEdit || idx === 0}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroups((prev) => move(prev, idx, 1))}
                      disabled={!canEdit || idx === groups.length - 1}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroups((prev) => prev.filter((g) => g.id !== it.id))}
                      disabled={!canEdit}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void save()}
          disabled={!canEdit}
          className={cx(ui.button.base, ui.button.primary, ui.button.md)}
        >
          {saving ? "Saving…" : "Save featured"}
        </button>
      </div>
    </div>
  );
}
