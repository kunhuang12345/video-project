"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem } from "@/lib/groupModels";
import { useHybridList } from "@/lib/hybridList";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function safeVideoItems(data: unknown): VideoListItem[] {
  return extractVideoItems(data).map((v) => ({
    videoId: v.videoId,
    title: typeof v.title === "string" && v.title.trim() ? v.title : v.videoId,
    description: typeof v.description === "string" ? v.description : "",
    status: typeof v.status === "string" ? v.status : "",
    publishedAt: v.publishedAt ?? null,
    createdAt: v.createdAt ?? null,
    thumbnailUrl: v.thumbnailUrl ?? null,
  }));
}

function parseVideoId(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "watch" && parts[1]) {
      return decodeURIComponent(parts[1]);
    }
  } catch {
    // ignore
  }

  return trimmed;
}

export default function GroupDetailClient({ groupId }: { groupId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const groupPath = `/groups/${encodeURIComponent(groupId)}`;
  const groupWatchBase = `/watch`;

  const isPublicView = (searchParams.get("public") ?? "") === "1";

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    setToken(getStoredAuthToken());
  }, []);

  const [groupName, setGroupName] = useState<string | null>(null);
  const [ownerGroup, setOwnerGroup] = useState<GroupListItem | null>(null);

  const [addValue, setAddValue] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [removeBusyId, setRemoveBusyId] = useState<string | null>(null);
  const [copyBusyId, setCopyBusyId] = useState<string | null>(null);

  const [renameValue, setRenameValue] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);

  const [deleteArmed, setDeleteArmed] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const ownerListHeaders = useMemo(
    () => (authHeader ? { Authorization: authHeader } : undefined),
    [authHeader],
  );

  const onOwnerUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref(groupPath));
  }, [groupPath, router]);

  const publicVideos = useHybridList<VideoListItem>({
    enabled: true,
    key: `group-public:${groupId}`,
    endpoint: `/v1/groups/${encodeURIComponent(groupId)}`,
    baseQuery: "",
    pageSize: 24,
    maxLimit: 100,
    notFoundMessage: "Group not found (or has no published videos).",
    extractItems: safeVideoItems,
    onData: (data) => {
      if (!data || typeof data !== "object") return;
      const raw = data as Record<string, unknown>;
      if (typeof raw.name === "string" && raw.name.trim()) {
        setGroupName(raw.name.trim());
      }
    },
  });

  useEffect(() => {
    if (!authHeader) return;
    if (isPublicView) {
      setOwnerGroup(null);
      return;
    }

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath("/v1/me/groups?limit=100"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });
        if (res.status === 401) {
          clearStoredAuthToken();
          setToken(null);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as unknown;
        const mine = extractGroupItems(data).find((g) => g.groupId === groupId) ?? null;
        setOwnerGroup(mine);
        if (mine?.name) {
          setGroupName(mine.name);
          setRenameValue((prev) => (prev ? prev : mine.name));
        }
      } catch {
        // ignore
      }
    })();
    return () => ac.abort();
  }, [authHeader, groupId, isPublicView]);

  useEffect(() => {
    if (!renameValue.trim() && groupName) {
      setRenameValue(groupName);
    }
  }, [groupName, renameValue]);

  const ownerVideos = useHybridList<VideoListItem>({
    enabled: Boolean(!isPublicView && authHeader && ownerGroup),
    key: `group-owner:${groupId}:${reloadNonce}`,
    endpoint: `/v1/me/groups/${encodeURIComponent(groupId)}/videos`,
    baseQuery: "",
    pageSize: 24,
    maxLimit: 100,
    headers: ownerListHeaders,
    onUnauthorized: onOwnerUnauthorized,
    extractItems: safeVideoItems,
  });

  const onTogglePublicView = useCallback(
    (next: boolean) => {
      try {
        const params = new URLSearchParams(searchParams.toString());
        if (next) params.set("public", "1");
        else params.delete("public");
        const qs = params.toString();
        router.replace(qs ? `${groupPath}?${qs}` : groupPath);
      } catch {
        router.replace(next ? `${groupPath}?public=1` : groupPath);
      }
    },
    [groupPath, router, searchParams],
  );

  const onCopyGroupLink = useCallback(async () => {
    if (typeof window === "undefined") return;
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      toast({ variant: "success", title: "Group link copied.", description: url });
    } catch {
      toast({
        variant: "error",
        title: "Copy failed.",
        description: "Your browser blocked clipboard access. You can copy the link from the address bar.",
      });
    }
  }, [toast]);

  const playAllVideoId = useMemo(() => {
    const ownerFirst = ownerVideos.items[0]?.videoId ?? null;
    const publicFirst = publicVideos.items[0]?.videoId ?? null;
    return ownerFirst ?? publicFirst;
  }, [ownerVideos.items, publicVideos.items]);

  const playAllHref = useMemo(() => {
    if (!playAllVideoId) return null;
    const params = new URLSearchParams();
    params.set("groupId", groupId);
    return `${groupWatchBase}/${encodeURIComponent(playAllVideoId)}?${params.toString()}`;
  }, [groupId, groupWatchBase, playAllVideoId]);

  const onCopyVideoLink = useCallback(
    async (videoId: string) => {
      if (typeof window === "undefined") return;
      if (copyBusyId) return;

      const params = new URLSearchParams();
      params.set("groupId", groupId);
      const path = `${groupWatchBase}/${encodeURIComponent(videoId)}?${params.toString()}`;
      const url = `${window.location.origin}${path}`;

      try {
        setCopyBusyId(videoId);
        await navigator.clipboard.writeText(url);
        toast({ variant: "success", title: "Link copied.", description: url });
      } catch {
        toast({
          variant: "error",
          title: "Copy failed.",
          description: "Your browser blocked clipboard access. You can copy the link from the address bar.",
        });
      } finally {
        setCopyBusyId(null);
      }
    },
    [copyBusyId, groupId, groupWatchBase, toast],
  );

  const onAdd = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!authHeader) {
        router.push(loginHref(groupPath));
        return;
      }

      const videoId = parseVideoId(addValue);
      if (!videoId) {
        setError("Paste a watch URL or a videoId.");
        return;
      }

      setAddBusy(true);
      setError(null);
      setNotice(null);
      try {
        const res = await fetch(
          apiPath(
            `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(videoId)}`,
          ),
          {
            method: "PUT",
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );
        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref(groupPath));
          return;
        }
        if (!res.ok) throw new Error(`Add failed: ${res.status}`);
        setAddValue("");
        setNotice("Added.");
        setReloadNonce((n) => n + 1);
      } catch (e2) {
        setError((e2 as Error).message || "Failed to add");
      } finally {
        setAddBusy(false);
      }
    },
    [addValue, authHeader, groupId, groupPath, router],
  );

  const onRemove = useCallback(
    async (videoId: string) => {
      if (!authHeader) {
        router.push(loginHref(groupPath));
        return;
      }
      if (removeBusyId) return;
      setError(null);
      setNotice(null);
      setRemoveBusyId(videoId);
      try {
        const res = await fetch(
          apiPath(
            `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(videoId)}`,
          ),
          {
            method: "DELETE",
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );
        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref(groupPath));
          return;
        }
        if (!res.ok) throw new Error(`Remove failed: ${res.status}`);
        setNotice("Removed.");
        setReloadNonce((n) => n + 1);
      } catch (e2) {
        setError((e2 as Error).message || "Failed to remove");
      } finally {
        setRemoveBusyId(null);
      }
    },
    [authHeader, groupId, groupPath, removeBusyId, router],
  );

  const onRename = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!authHeader) {
        router.push(loginHref(groupPath));
        return;
      }

      const nextName = renameValue.trim();
      if (!nextName) {
        setError("Group name is required.");
        toast({ variant: "error", title: "Group name is required." });
        return;
      }
      if (nextName.length > 120) {
        setError("Group name is too long.");
        toast({ variant: "error", title: "Group name is too long." });
        return;
      }

      setRenameBusy(true);
      setError(null);
      setNotice(null);
      setDeleteArmed(false);

      try {
        const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}`), {
          method: "PATCH",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ name: nextName }),
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          router.replace(loginHref(groupPath));
          return;
        }

        if (!res.ok) {
          throw new Error(`Rename failed: ${res.status}`);
        }

        setGroupName(nextName);
        setOwnerGroup((prev) => (prev ? { ...prev, name: nextName } : prev));
        setNotice("Renamed.");
        toast({ variant: "success", title: "Group renamed." });
      } catch (e2) {
        const msg = (e2 as Error).message || "Rename failed";
        setError(msg);
        toast({ variant: "error", title: "Rename failed.", description: msg });
      } finally {
        setRenameBusy(false);
      }
    },
    [authHeader, groupId, groupPath, renameValue, router, toast],
  );

  const onDelete = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref(groupPath));
      return;
    }

    setDeleteBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}`), {
        method: "DELETE",
        headers: { accept: "application/json", Authorization: authHeader },
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref(groupPath));
        return;
      }

      if (!res.ok) {
        throw new Error(`Delete failed: ${res.status}`);
      }

      toast({ variant: "success", title: "Group deleted." });
      router.push("/groups");
      router.refresh();
    } catch (e2) {
      const msg = (e2 as Error).message || "Delete failed";
      setError(msg);
      toast({ variant: "error", title: "Delete failed.", description: msg });
      setDeleteBusy(false);
      return;
    } finally {
      setDeleteArmed(false);
      setDeleteBusy(false);
    }
  }, [authHeader, groupId, groupPath, router, toast]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {groupName ?? "Group"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Public view shows published videos only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onCopyGroupLink}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Copy link
          </button>
          <button
            type="button"
            aria-pressed={isPublicView}
            onClick={() => onTogglePublicView(!isPublicView)}
            className={cx(
              ui.button.base,
              ui.button.secondary,
              ui.button.sm,
              isPublicView ? "border-accent/40 bg-accent/10" : "",
            )}
          >
            Public view: {isPublicView ? "On" : "Off"}
          </button>
          {playAllHref ? (
            <Link
              href={playAllHref}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Play all
            </Link>
          ) : null}
          <Link
            href="/groups"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Back to My groups
          </Link>
        </div>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
          <div className="text-sm font-medium">Action failed</div>
          <div className="mt-1 text-sm text-muted-foreground">{error}</div>
        </div>
      ) : null}

      {notice ? <div className="text-sm text-muted-foreground">{notice}</div> : null}

      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Published videos</h2>
        {publicVideos.loading ? (
          <div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />
        ) : publicVideos.error ? (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">{publicVideos.error}</div>
            <div className="mt-1 text-sm text-muted-foreground">
              If you own this group, log in to manage it.
            </div>
          </div>
        ) : publicVideos.items.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">No published videos</div>
            <div className="mt-1 text-sm text-muted-foreground">
              This group has no published videos yet.
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {publicVideos.items.map((v) => (
                <VideoCard
                  key={v.videoId}
                  video={v}
                  href={`${groupWatchBase}/${encodeURIComponent(v.videoId)}?groupId=${encodeURIComponent(groupId)}`}
                  showStatus={false}
                />
              ))}
            </div>
            {publicVideos.hasMore ? (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={publicVideos.loadMore}
                  disabled={publicVideos.loadingMore}
                  className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {publicVideos.loadingMore ? "Loading…" : "Load more"}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {isPublicView ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Public view enabled</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Owner controls are hidden. Turn off Public view to manage videos.
          </div>
        </div>
      ) : ownerGroup ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold">Manage (owner)</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Rename/delete your group, and manage which videos are inside.
              </p>
            </div>
            <Link
              href={loginHref(groupPath)}
              className="text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              Switch account
            </Link>
          </div>

          <div className="grid gap-4 rounded-2xl border border-border bg-surface p-5">
            <form onSubmit={onRename} className="flex flex-col gap-2 sm:flex-row">
              <input
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                placeholder="Group name…"
                className={cx(ui.control.base, "sm:min-w-0 sm:flex-1")}
                disabled={renameBusy || deleteBusy}
              />
              <button
                type="submit"
                disabled={renameBusy || deleteBusy || renameValue.trim() === (groupName ?? "").trim()}
                className={cx(ui.button.base, ui.button.primary, ui.button.sm, "shrink-0 whitespace-nowrap")}
              >
                {renameBusy ? "Saving…" : "Save name"}
              </button>
            </form>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-muted-foreground">
                Deleting removes this group but does not delete videos.
              </div>
              <div className="flex flex-wrap gap-2">
                {deleteArmed ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setDeleteArmed(false)}
                      disabled={deleteBusy || renameBusy}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDelete()}
                      disabled={deleteBusy || renameBusy}
                      className={cx(ui.button.base, ui.button.destructive, ui.button.sm)}
                    >
                      {deleteBusy ? "Deleting…" : "Confirm delete"}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDeleteArmed(true)}
                    disabled={deleteBusy || renameBusy}
                    className={cx(ui.button.base, ui.button.destructive, ui.button.sm)}
                  >
                    Delete group
                  </button>
                )}
              </div>
            </div>
          </div>

          <form onSubmit={onAdd} className="flex flex-col gap-2 sm:flex-row">
            <input
              value={addValue}
              onChange={(e) => setAddValue(e.target.value)}
              placeholder="Paste /watch/<id> or videoId…"
              className={ui.control.base}
              disabled={addBusy}
            />
            <button
              type="submit"
              disabled={addBusy}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm, "shrink-0")}
            >
              {addBusy ? "Adding…" : "Add"}
            </button>
          </form>

          {ownerVideos.loading ? (
            <div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />
          ) : ownerVideos.error ? (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
              <div className="text-sm font-medium">Couldn’t load group videos</div>
              <div className="mt-1 text-sm text-muted-foreground">
                {ownerVideos.error}
              </div>
            </div>
          ) : ownerVideos.items.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-6">
              <div className="text-sm font-medium">This group is empty</div>
              <div className="mt-1 text-sm text-muted-foreground">
                Add a video by ID to start building the group.
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {ownerVideos.items.map((v) => (
                  <div key={v.videoId} className="space-y-2">
                    <VideoCard
                      video={v}
                      href={`${groupWatchBase}/${encodeURIComponent(v.videoId)}?groupId=${encodeURIComponent(groupId)}`}
                      showStatus
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void onCopyVideoLink(v.videoId)}
                        disabled={copyBusyId === v.videoId}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs, "flex-1")}
                      >
                        {copyBusyId === v.videoId ? "Copying…" : "Copy link"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemove(v.videoId)}
                        disabled={removeBusyId === v.videoId}
                        className={cx(ui.button.base, ui.button.destructive, ui.button.xs, "flex-1")}
                      >
                        {removeBusyId === v.videoId ? "Removing…" : "Remove"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {ownerVideos.hasMore ? (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={ownerVideos.loadMore}
                    disabled={ownerVideos.loadingMore}
                    className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {ownerVideos.loadingMore ? "Loading…" : "Load more"}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : authHeader ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Not your group</div>
          <div className="mt-1 text-sm text-muted-foreground">
            You’re logged in, but you don’t own this group.
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Log in to manage this group</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Owners can add and remove videos.
          </div>
          <div className="mt-5">
            <Link
              href={loginHref(groupPath)}
              className="inline-flex items-center rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Log in
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
