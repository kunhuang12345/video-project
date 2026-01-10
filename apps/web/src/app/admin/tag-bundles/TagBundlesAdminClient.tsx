"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";

type AdminTagBundle = {
  bundleId: string;
  title: string;
  description: string | null;
  tags: string[];
  position: number;
};

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function parseAdminBundles(data: unknown): AdminTagBundle[] {
  if (!data || typeof data !== "object") return [];
  const rawItems =
    "items" in (data as Record<string, unknown>)
      ? (data as { items?: unknown }).items
      : null;
  if (!Array.isArray(rawItems)) return [];

  return rawItems.flatMap((it): AdminTagBundle[] => {
    if (!it || typeof it !== "object") return [];
    const obj = it as Record<string, unknown>;
    const bundleId = typeof obj.bundleId === "string" ? obj.bundleId : null;
    const title = typeof obj.title === "string" ? obj.title.trim() : "";
    const position = typeof obj.position === "number" ? obj.position : Number(obj.position);
    if (!bundleId || !title) return [];
    if (!Number.isFinite(position) || position < 0) return [];

    const description =
      typeof obj.description === "string"
        ? obj.description.trim() || null
        : obj.description === null
          ? null
          : null;
    const tags = Array.isArray(obj.tags)
      ? obj.tags.flatMap((t): string[] => (typeof t === "string" && t.trim() ? [t.trim()] : [])).slice(0, 20)
      : [];

    return [{ bundleId, title, description, tags, position: Math.floor(position) }];
  });
}

function normalizeTagsInput(raw: string): string[] {
  const tags = raw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => t.toLowerCase());
  const uniq: string[] = [];
  const seen = new Set<string>();
  for (const t of tags) {
    if (seen.has(t)) continue;
    seen.add(t);
    uniq.push(t);
    if (uniq.length >= 20) break;
  }
  return uniq;
}

export default function TagBundlesAdminClient() {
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
        router.replace(loginHref("/admin/tag-bundles"));
        return;
      }
      setToken(stored);
      setAuthChecked(true);
    });
  }, [router]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref("/admin/tag-bundles"));
  }, [router]);

  const [forbidden, setForbidden] = useState(false);

  const [items, setItems] = useState<AdminTagBundle[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (!authHeader) return;
    const ac = new AbortController();
    (async () => {
      try {
        setLoading(true);
        setError(null);
        setForbidden(false);

        const res = await fetch(apiPath("/v1/admin/tag-bundles"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        if (res.status === 403) {
          setForbidden(true);
          setItems([]);
          return;
        }
        if (res.status === 404) {
          setItems([]);
          setError("Tag bundles admin endpoints aren’t available yet.");
          return;
        }
        if (!res.ok) throw new Error(`Load failed: ${res.status}`);

        const data = (await res.json()) as unknown;
        const parsed = parseAdminBundles(data).sort((a, b) => a.position - b.position);
        setItems(parsed);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load tag bundles");
        }
      } finally {
        setLoading(false);
      }
    })();
    return () => ac.abort();
  }, [authHeader, onUnauthorized, reloadNonce]);

  const [createTitle, setCreateTitle] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [createTags, setCreateTags] = useState("");
  const [createBusy, setCreateBusy] = useState(false);

  const onCreate = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!authHeader) return;
      if (createBusy) return;

      const title = createTitle.trim();
      if (!title) {
        toast({ variant: "error", title: "Title is required." });
        return;
      }

      const tags = normalizeTagsInput(createTags);
      if (tags.length === 0) {
        toast({ variant: "error", title: "At least one tag is required." });
        return;
      }

      setCreateBusy(true);
      try {
        const res = await fetch(apiPath("/v1/admin/tag-bundles"), {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({
            title,
            description: createDescription.trim() || undefined,
            tags,
          }),
        });

        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        if (res.status === 403) {
          setForbidden(true);
          return;
        }
        if (!res.ok) throw new Error(`Create failed: ${res.status}`);

        setCreateTitle("");
        setCreateDescription("");
        setCreateTags("");
        toast({ variant: "success", title: "Tag bundle created." });
        setReloadNonce((n) => n + 1);
      } catch (e2) {
        toast({
          variant: "error",
          title: "Create failed.",
          description: (e2 as Error).message || "Request failed",
        });
      } finally {
        setCreateBusy(false);
      }
    },
    [authHeader, createBusy, createDescription, createTags, createTitle, onUnauthorized, toast],
  );

  const [editOpen, setEditOpen] = useState<AdminTagBundle | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editBusy, setEditBusy] = useState(false);

  const onOpenEdit = useCallback((b: AdminTagBundle) => {
    setEditOpen(b);
    setEditTitle(b.title);
    setEditDescription(b.description ?? "");
    setEditTags(b.tags.join(", "));
  }, []);

  const onCloseEdit = useCallback(() => {
    if (editBusy) return;
    setEditOpen(null);
    setEditTitle("");
    setEditDescription("");
    setEditTags("");
  }, [editBusy]);

  const onSaveEdit = useCallback(async () => {
    if (!authHeader) return;
    if (!editOpen) return;
    if (editBusy) return;

    const title = editTitle.trim();
    if (!title) {
      toast({ variant: "error", title: "Title is required." });
      return;
    }
    const tags = normalizeTagsInput(editTags);
    if (tags.length === 0) {
      toast({ variant: "error", title: "At least one tag is required." });
      return;
    }

    setEditBusy(true);
    try {
      const res = await fetch(apiPath(`/v1/admin/tag-bundles/${encodeURIComponent(editOpen.bundleId)}`), {
        method: "PATCH",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({
          title,
          description: editDescription.trim() || null,
          tags,
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) throw new Error(`Save failed: ${res.status}`);

      toast({ variant: "success", title: "Tag bundle updated." });
      setReloadNonce((n) => n + 1);
      onCloseEdit();
    } catch (e) {
      toast({
        variant: "error",
        title: "Save failed.",
        description: (e as Error).message || "Request failed",
      });
    } finally {
      setEditBusy(false);
    }
  }, [authHeader, editBusy, editDescription, editOpen, editTags, editTitle, onCloseEdit, onUnauthorized, toast]);

  const onMove = useCallback(
    async (bundleId: string, position: number) => {
      if (!authHeader) return;
      if (position < 0) return;

      try {
        const res = await fetch(apiPath(`/v1/admin/tag-bundles/${encodeURIComponent(bundleId)}`), {
          method: "PATCH",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ position }),
        });

        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        if (res.status === 403) {
          setForbidden(true);
          return;
        }
        if (!res.ok) throw new Error(`Reorder failed: ${res.status}`);

        setReloadNonce((n) => n + 1);
      } catch (e) {
        toast({
          variant: "error",
          title: "Reorder failed.",
          description: (e as Error).message || "Request failed",
        });
      }
    },
    [authHeader, onUnauthorized, toast],
  );

  const onDelete = useCallback(
    async (bundleId: string) => {
      if (!authHeader) return;
      if (!confirm("Delete this tag bundle?")) return;

      try {
        const res = await fetch(apiPath(`/v1/admin/tag-bundles/${encodeURIComponent(bundleId)}`), {
          method: "DELETE",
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
        if (!res.ok) throw new Error(`Delete failed: ${res.status}`);

        toast({ variant: "success", title: "Tag bundle deleted." });
        setReloadNonce((n) => n + 1);
      } catch (e) {
        toast({
          variant: "error",
          title: "Delete failed.",
          description: (e as Error).message || "Request failed",
        });
      }
    },
    [authHeader, onUnauthorized, toast],
  );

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
          <h1 className="text-2xl font-semibold tracking-tight">Tag bundles</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage curated tag sets shown on `/tag-bundles`.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/tag-bundles" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            View public page
          </Link>
          <Link href="/admin" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Back to Admin
          </Link>
        </div>
      </div>

      <form onSubmit={onCreate} className="rounded-2xl border border-border bg-surface p-5">
        <div className="text-sm font-semibold">Create bundle</div>
        <div className="mt-1 text-sm text-muted-foreground">
          Enter a title and comma-separated tags.
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className="grid gap-2">
            <span className="text-xs font-medium text-muted-foreground">Title</span>
            <input
              value={createTitle}
              onChange={(e) => setCreateTitle(e.target.value)}
              className={ui.control.base}
              disabled={createBusy}
              placeholder="e.g. Travel starters"
            />
          </label>
          <label className="grid gap-2">
            <span className="text-xs font-medium text-muted-foreground">Tags (comma-separated)</span>
            <input
              value={createTags}
              onChange={(e) => setCreateTags(e.target.value)}
              className={ui.control.base}
              disabled={createBusy}
              placeholder="travel, music, food"
            />
          </label>
        </div>
        <label className="mt-3 grid gap-2">
          <span className="text-xs font-medium text-muted-foreground">Description (optional)</span>
          <textarea
            value={createDescription}
            onChange={(e) => setCreateDescription(e.target.value)}
            className={cx(ui.control.base, "min-h-20 py-2")}
            disabled={createBusy}
            placeholder="Short description…"
          />
        </label>
        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            disabled={createBusy}
            className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
          >
            {createBusy ? "Creating…" : "Create"}
          </button>
        </div>
      </form>

      {loading ? (
        <div className={cx("h-44", ui.skeleton)} />
      ) : error ? (
        <div className={cx(ui.banner.base, ui.banner.error)}>
          <div className="font-medium">Couldn’t load bundles</div>
          <div className="mt-1 text-muted-foreground">{error}</div>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">No tag bundles</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Create your first bundle above.
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((b, idx) => (
            <div key={b.bundleId} className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="text-sm font-semibold">{b.title}</div>
                  <div className="mt-1 text-xs text-muted-foreground font-mono">
                    {b.bundleId}
                  </div>
                  {b.description ? (
                    <div className="mt-2 text-sm text-muted-foreground">{b.description}</div>
                  ) : null}
                  {b.tags.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {b.tags.map((t) => (
                        <span
                          key={`${b.bundleId}:${t}`}
                          className="rounded-full border border-border bg-surface-2 px-2 py-1 text-xs font-medium text-muted-foreground"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onMove(b.bundleId, b.position - 1)}
                    disabled={idx === 0}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    onClick={() => onMove(b.bundleId, b.position + 1)}
                    disabled={idx === items.length - 1}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Down
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenEdit(b)}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDelete(b.bundleId)}
                    className={cx(ui.button.base, ui.button.destructive, ui.button.xs)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {editOpen ? (
        <div className="fixed inset-0 z-40 bg-black/40 p-4" role="presentation" onClick={onCloseEdit}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit tag bundle"
            className="mx-auto w-full max-w-lg rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold">Edit bundle</div>
            <div className="mt-1 text-xs text-muted-foreground font-mono">{editOpen.bundleId}</div>

            <div className="mt-4 grid gap-3">
              <label className="grid gap-2">
                <span className="text-xs font-medium text-muted-foreground">Title</span>
                <input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className={ui.control.base}
                  disabled={editBusy}
                />
              </label>
              <label className="grid gap-2">
                <span className="text-xs font-medium text-muted-foreground">Tags (comma-separated)</span>
                <input
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  className={ui.control.base}
                  disabled={editBusy}
                />
              </label>
              <label className="grid gap-2">
                <span className="text-xs font-medium text-muted-foreground">Description</span>
                <textarea
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className={cx(ui.control.base, "min-h-20 py-2")}
                  disabled={editBusy}
                  placeholder="Optional description…"
                />
              </label>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseEdit}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                disabled={editBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void onSaveEdit()}
                className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                disabled={editBusy}
              >
                {editBusy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

