"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem, type GroupVisibility } from "@/lib/groupModels";
import { useHybridList } from "@/lib/hybridList";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import OwnerGroupCard from "./OwnerGroupCard";

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // ignore and fall back
  }

  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.focus();
    el.select();
    document.execCommand("copy");
    document.body.removeChild(el);
    return true;
  } catch {
    return false;
  }
}

export default function GroupsClient() {
  const router = useRouter();
  const { toast } = useToast();

  const [token, setToken] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const [query, setQuery] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);

  const [createName, setCreateName] = useState("");
  const [createVisibility, setCreateVisibility] = useState<GroupVisibility>("private");
  const [createBusy, setCreateBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [busyById, setBusyById] = useState<Record<string, boolean>>({});
  const [deletedById, setDeletedById] = useState<Record<string, boolean>>({});
  const [nameOverrideById, setNameOverrideById] = useState<Record<string, string>>({});

  const [renameOpen, setRenameOpen] = useState<{ groupId: string; name: string } | null>(
    null,
  );
  const [renameValue, setRenameValue] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);

  useEffect(() => {
    setToken(getStoredAuthToken());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (!token) {
      router.replace(loginHref("/groups"));
    }
  }, [hydrated, router, token]);

  const authHeader = useMemo(
    () => (token ? bearerToken(token) : null),
    [token],
  );

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    return params.toString();
  }, [query]);

  const listHeaders = useMemo(
    () => (authHeader ? { Authorization: authHeader } : undefined),
    [authHeader],
  );

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref("/groups"));
  }, [router]);

  const list = useHybridList<GroupListItem>({
    enabled: Boolean(authHeader),
    key: `me-groups:${reloadNonce}:${baseQuery}`,
    endpoint: "/v1/me/groups",
    baseQuery,
    pageSize: 24,
    maxLimit: 100,
    headers: listHeaders,
    onUnauthorized,
    extractItems: extractGroupItems,
  });

  const onCreate = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!authHeader) return;

      const name = createName.trim();
      if (!name) {
        setError("Group name is required.");
        return;
      }

      setCreateBusy(true);
      setError(null);
      try {
        const res = await fetch(apiPath("/v1/me/groups"), {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ name, visibility: createVisibility }),
        });
        if (res.status === 401) {
          clearStoredAuthToken();
          setToken(null);
          router.replace(loginHref("/groups"));
          return;
        }
        if (!res.ok) {
          throw new Error(`Create failed: ${res.status}`);
        }
        setCreateName("");
        setCreateVisibility("private");
        toast({ variant: "success", title: "Group created." });
        setReloadNonce((n) => n + 1);
      } catch (e2) {
        const msg = (e2 as Error).message || "Failed to create group";
        setError(msg);
        toast({ variant: "error", title: "Create failed.", description: msg });
      } finally {
        setCreateBusy(false);
      }
    },
    [authHeader, createName, createVisibility, router, toast],
  );

  const onCopyGroupLink = useCallback(
    async (group: GroupListItem) => {
      if (group.visibility === "private" || !group.visibility) {
        toast({
          variant: "info",
          title: "This group is private.",
          description: "Set visibility to Unlisted or Public to copy a shareable link.",
        });
        return;
      }

      const url = `${window.location.origin}/playlists/${encodeURIComponent(group.groupId)}`;
      const ok = await copyText(url);
      toast({
        variant: ok ? "success" : "error",
        title: ok ? "Playlist link copied." : "Copy failed.",
        description: ok ? url : undefined,
      });
    },
    [toast],
  );

  const onDelete = useCallback(
    async (groupId: string) => {
      if (!authHeader) return;
      if (busyById[groupId]) return;
      if (!confirm("Delete this group? This cannot be undone.")) return;

      setBusyById((prev) => ({ ...prev, [groupId]: true }));
      setError(null);

      try {
        const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}`), {
          method: "DELETE",
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401) {
          onUnauthorized();
          return;
        }

        if (!res.ok) throw new Error(`Delete failed: ${res.status}`);

        setDeletedById((prev) => ({ ...prev, [groupId]: true }));
        toast({ variant: "success", title: "Group deleted." });
      } catch (e) {
        const msg = (e as Error).message || "Delete failed";
        setError(msg);
        toast({ variant: "error", title: "Delete failed.", description: msg });
      } finally {
        setBusyById((prev) => {
          const next = { ...prev };
          delete next[groupId];
          return next;
        });
      }
    },
    [authHeader, busyById, onUnauthorized, toast],
  );

  const onOpenRename = useCallback((g: GroupListItem) => {
    setRenameOpen({ groupId: g.groupId, name: g.name });
    setRenameValue(g.name);
  }, []);

  const onCloseRename = useCallback(() => {
    if (renameBusy) return;
    setRenameOpen(null);
    setRenameValue("");
  }, [renameBusy]);

  const onSubmitRename = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!authHeader) return;
      if (!renameOpen) return;

      const nextName = renameValue.trim();
      if (!nextName) {
        toast({ variant: "error", title: "Group name is required." });
        return;
      }
      if (nextName.length > 120) {
        toast({ variant: "error", title: "Group name is too long." });
        return;
      }

      setRenameBusy(true);
      setError(null);

      try {
        const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(renameOpen.groupId)}`), {
          method: "PATCH",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ name: nextName }),
        });

        if (res.status === 401) {
          onUnauthorized();
          return;
        }

        if (!res.ok) throw new Error(`Rename failed: ${res.status}`);

        setNameOverrideById((prev) => ({ ...prev, [renameOpen.groupId]: nextName }));
        toast({ variant: "success", title: "Group renamed." });
        setReloadNonce((n) => n + 1);
        onCloseRename();
      } catch (e) {
        const msg = (e as Error).message || "Rename failed";
        setError(msg);
        toast({ variant: "error", title: "Rename failed.", description: msg });
      } finally {
        setRenameBusy(false);
      }
    },
    [authHeader, onCloseRename, onUnauthorized, renameOpen, renameValue, toast],
  );

  if (!hydrated) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (!token) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted-foreground">
        Redirecting to Log in…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My groups</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Create playlists (groups), then add videos from a group page. Public users only
          see published videos. Set visibility to Unlisted or Public to share.
        </p>
      </div>
        <Link
          href="/upload"
          className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
        >
          Upload MP4
        </Link>
      </div>

      <form onSubmit={onCreate} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={createName}
          onChange={(e) => setCreateName(e.target.value)}
          placeholder="New group name…"
          className={ui.control.base}
        />
        <select
          value={createVisibility}
          onChange={(e) => setCreateVisibility(e.target.value as GroupVisibility)}
          className={cx(ui.control.base, "sm:w-44")}
          aria-label="Group visibility"
        >
          <option value="private">Private</option>
          <option value="unlisted">Unlisted</option>
          <option value="public">Public</option>
        </select>
        <button
          type="submit"
          disabled={createBusy}
          className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
        >
          {createBusy ? "Creating…" : "Create"}
        </button>
      </form>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter my groups…"
          className={cx(ui.control.base, "sm:max-w-sm")}
        />
      </div>

      {error ? (
        <ErrorState title="Action failed" message={error} />
      ) : null}

      {list.loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl border border-border bg-muted"
            />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState title="Couldn’t load groups" message={list.error} />
      ) : list.items.filter((it) => !deletedById[it.groupId]).length === 0 ? (
        <EmptyState
          title="No groups yet"
          description="Create your first group to start organizing videos."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {list.items
              .filter((it) => !deletedById[it.groupId])
              .map((g) => {
                const override = nameOverrideById[g.groupId];
                const displayGroup = override ? { ...g, name: override } : g;
                const busy = Boolean(busyById[g.groupId]) || renameBusy;

                return (
                  <OwnerGroupCard
                    key={displayGroup.groupId}
                    group={displayGroup}
                    href={`/groups/${encodeURIComponent(displayGroup.groupId)}`}
                    busy={busy}
                    onCopyLink={() => void onCopyGroupLink(displayGroup)}
                    onRename={() => onOpenRename(displayGroup)}
                    onDelete={() => void onDelete(displayGroup.groupId)}
                  />
                );
              })}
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

      {renameOpen ? (
        <div className="fixed inset-0 z-40 bg-black/40 p-4" role="presentation" onClick={onCloseRename}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Rename group"
            className="mx-auto w-full max-w-md rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold">Rename group</div>
            <div className="mt-1 text-xs text-muted-foreground">Group ID: {renameOpen.groupId}</div>

            <form onSubmit={onSubmitRename} className="mt-4 space-y-3">
              <input
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className={ui.control.base}
                placeholder="New name…"
                autoFocus
                disabled={renameBusy}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onCloseRename}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                  disabled={renameBusy}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                  disabled={renameBusy}
                >
                  {renameBusy ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
