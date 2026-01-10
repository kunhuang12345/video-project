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

function extractVideoId(token: string): string | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  const fromPath = (pathname: string): string | null => {
    const parts = pathname.split("/").filter(Boolean);
    if (parts[0] === "watch" && parts[1]) {
      try {
        return decodeURIComponent(parts[1]);
      } catch {
        return parts[1];
      }
    }
    return null;
  };

  try {
    const url = new URL(trimmed);
    return fromPath(url.pathname);
  } catch {
    // ignore
  }

  if (trimmed.startsWith("/watch/")) {
    return fromPath(trimmed);
  }

  return trimmed;
}

function parseImportedVideoIds(text: string): string[] {
  const tokens = text.split(/[\s,]+/g).map((it) => it.trim()).filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tok of tokens) {
    const id = extractVideoId(tok);
    if (!id) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= 200) break;
  }
  return out;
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

  const [importOpen, setImportOpen] = useState(false);
  const [importName, setImportName] = useState("");
  const [importVisibility, setImportVisibility] = useState<GroupVisibility>("private");
  const [importText, setImportText] = useState("");
  const [importBusy, setImportBusy] = useState(false);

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

  const onCloseImport = useCallback(() => {
    if (importBusy) return;
    setImportOpen(false);
    setImportName("");
    setImportVisibility("private");
    setImportText("");
  }, [importBusy]);

  const onImport = useCallback(async () => {
    if (!authHeader) return;
    if (importBusy) return;

    const ids = parseImportedVideoIds(importText);
    if (ids.length === 0) {
      setError("Paste at least one watch link or video ID.");
      return;
    }

    const name = importName.trim() || "Imported playlist";

    setImportBusy(true);
    setError(null);
    try {
      const createRes = await fetch(apiPath("/v1/me/groups"), {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ name, visibility: importVisibility }),
      });

      if (createRes.status === 401 || createRes.status === 403) {
        onUnauthorized();
        return;
      }
      if (!createRes.ok) throw new Error(`Create failed: ${createRes.status}`);

      const created = (await createRes.json().catch(() => null)) as { groupId?: unknown } | null;
      const groupId = created && typeof created.groupId === "string" ? created.groupId : null;
      if (!groupId) throw new Error("Create failed: missing groupId");

      const queue = [...ids];
      const counts = { added: 0, failed: 0, skipped: 0 };

      const workerCount = Math.min(5, queue.length);
      const workers = Array.from({ length: workerCount }).map(async () => {
        const local = { added: 0, failed: 0, skipped: 0 };
        while (queue.length > 0) {
          const nextId = queue.shift();
          if (!nextId) break;
          try {
            const res = await fetch(
              apiPath(
                `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(nextId)}`,
              ),
              {
                method: "PUT",
                headers: { accept: "application/json", Authorization: authHeader },
              },
            );

            if (res.status === 401 || res.status === 403) {
              onUnauthorized();
              return;
            }

            if (res.status === 409) {
              local.skipped += 1;
              continue;
            }

            if (!res.ok && res.status !== 204) {
              local.failed += 1;
              continue;
            }

            local.added += 1;
          } catch {
            local.failed += 1;
          }
        }
        return local;
      });

      const results = await Promise.all(workers);
      for (const r of results) {
        if (!r) continue;
        counts.added += r.added;
        counts.failed += r.failed;
        counts.skipped += r.skipped;
      }

      toast({
        variant: counts.failed ? "error" : "success",
        title: "Import finished.",
        description: [
          `${counts.added} added`,
          counts.skipped ? `${counts.skipped} skipped` : null,
          counts.failed ? `${counts.failed} failed` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      });

      setReloadNonce((n) => n + 1);
      onCloseImport();
      router.push(`/groups/${encodeURIComponent(groupId)}`);
      router.refresh();
    } catch (e) {
      const msg = (e as Error).message || "Import failed";
      setError(msg);
      toast({ variant: "error", title: "Import failed.", description: msg });
    } finally {
      setImportBusy(false);
    }
  }, [authHeader, importBusy, importName, importText, importVisibility, onCloseImport, onUnauthorized, router, toast]);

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
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Import playlist
          </button>
          <Link href="/upload" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
            Upload MP4
          </Link>
        </div>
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

      {importOpen ? (
        <div className="fixed inset-0 z-40 bg-black/40 p-4" role="presentation" onClick={onCloseImport}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Import playlist"
            className="mx-auto w-full max-w-2xl rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Import playlist</div>
                <div className="mt-1 text-sm text-muted-foreground">
                  Paste watch links (one per line) or raw video IDs to create a new playlist.
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseImport}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                disabled={importBusy}
              >
                Close
              </button>
            </div>

            <div className="mt-4 grid gap-3">
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="grid gap-1 sm:col-span-2">
                  <span className="text-xs font-medium text-muted-foreground">Playlist name</span>
                  <input
                    value={importName}
                    onChange={(e) => setImportName(e.target.value)}
                    placeholder="Imported playlist"
                    className={ui.control.base}
                    disabled={importBusy}
                  />
                </label>
                <label className="grid gap-1">
                  <span className="text-xs font-medium text-muted-foreground">Visibility</span>
                  <select
                    value={importVisibility}
                    onChange={(e) => setImportVisibility(e.target.value as GroupVisibility)}
                    className={cx(ui.control.base, "h-10")}
                    disabled={importBusy}
                  >
                    <option value="private">Private</option>
                    <option value="unlisted">Unlisted</option>
                    <option value="public">Public</option>
                  </select>
                </label>
              </div>

              <label className="grid gap-1">
                <span className="text-xs font-medium text-muted-foreground">Links / IDs</span>
                <textarea
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  rows={8}
                  placeholder="https://example.com/watch/<videoId>\n<videoId>\n..."
                  className={cx(ui.control.base, "resize-y")}
                  disabled={importBusy}
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-muted-foreground">
                  {parseImportedVideoIds(importText).length} unique video ID(s) detected (max 200).
                </div>
                <button
                  type="button"
                  onClick={() => void onImport()}
                  disabled={importBusy || parseImportedVideoIds(importText).length === 0}
                  className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                >
                  {importBusy ? "Importing…" : "Import"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
