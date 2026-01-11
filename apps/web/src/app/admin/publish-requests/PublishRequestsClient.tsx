"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import VideoCover from "@/app/_components/VideoCover";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { useToast } from "@/app/_components/ui/toast";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { apiPath } from "@/lib/apiBasePath";
import { formatWhen } from "@/lib/formatWhen";
import { useHybridList } from "@/lib/hybridList";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type PublishRequestStatusFilter = "any" | "publish_requested" | "unpublish_requested" | "rejected";

const BULK_CONCURRENCY = 5;

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function normalizePublishRequestStatus(raw: string | null): PublishRequestStatusFilter {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "publish_requested") return "publish_requested";
  if (value === "unpublish_requested") return "unpublish_requested";
  if (value === "rejected") return "rejected";
  return "any";
}

function isPendingPublishRequest(status: string | null | undefined): boolean {
  const raw = (status ?? "").trim().toLowerCase();
  return raw === "publish_requested" || raw === "unpublish_requested";
}

function requestLabel(status: string | null | undefined): string {
  const raw = (status ?? "").trim().toLowerCase();
  if (!raw || raw === "none") return "—";
  if (raw === "publish_requested") return "Publish requested";
  if (raw === "unpublish_requested") return "Unpublish requested";
  if (raw === "rejected") return "Rejected";
  if (raw === "approved") return "Approved";
  return raw;
}

function requestBadgeClass(status: string | null | undefined): string {
  const raw = (status ?? "").trim().toLowerCase();
  if (raw === "publish_requested" || raw === "unpublish_requested") {
    return "border-accent/40 bg-accent/10 text-foreground";
  }
  if (raw === "rejected") return "border-red-500/30 bg-red-500/10 text-red-200";
  if (raw === "approved") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-200";
  return "border-border bg-surface-2 text-muted-foreground";
}

async function runWithConcurrency<T>(
  items: T[],
  worker: (item: T) => Promise<void>,
  concurrency: number,
): Promise<{ ok: number; errors: string[] }> {
  const errors: string[] = [];
  let ok = 0;

  const queue = [...items];
  while (queue.length > 0) {
    const batch = queue.splice(0, Math.max(1, concurrency));
    await Promise.all(
      batch.map(async (it) => {
        try {
          await worker(it);
          ok += 1;
        } catch (e) {
          errors.push((e as Error).message || "Request failed");
        }
      }),
    );
  }

  return { ok, errors };
}

export default function PublishRequestsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const q = (searchParams.get("q") ?? "").trim();
  const publishRequestStatus = normalizePublishRequestStatus(
    searchParams.get("publishRequestStatus"),
  );

  const [token, setToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  const [forbidden, setForbidden] = useState(false);
  const onForbidden = useCallback(() => setForbidden(true), []);

  const [selected, setSelected] = useState<VideoListItem | null>(null);
  const [selectedById, setSelectedById] = useState<Record<string, boolean>>({});
  const [busyById, setBusyById] = useState<Record<string, boolean>>({});
  const [bulkBusy, setBulkBusy] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectIds, setRejectIds] = useState<string[]>([]);

  const setUrlState = useCallback(
    (args: { q: string; publishRequestStatus: PublishRequestStatusFilter }) => {
      const sp = new URLSearchParams();
      if (args.publishRequestStatus !== "any") {
        sp.set("publishRequestStatus", args.publishRequestStatus);
      }
      if (args.q.trim()) sp.set("q", args.q.trim());
      const qs = sp.toString();
      router.replace(qs ? `/admin/publish-requests?${qs}` : "/admin/publish-requests");
    },
    [router],
  );

  useEffect(() => {
    queueMicrotask(() => {
      const stored = getStoredAuthToken();
      if (!stored) {
        setAuthChecked(true);
        router.replace(loginHref("/admin/publish-requests"));
        return;
      }
      setToken(stored);
      setAuthChecked(true);
    });
  }, [router]);

  useEffect(() => {
    setSelectedById({});
    setSelected(null);
  }, [publishRequestStatus, q]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref("/admin/publish-requests"));
  }, [router]);

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    params.set("publishRequestStatus", publishRequestStatus);
    if (q) params.set("q", q);
    return params.toString();
  }, [publishRequestStatus, q]);

  const list = useHybridList<VideoListItem>({
    enabled: Boolean(authHeader),
    key: `publish-requests:${publishRequestStatus}:${q}:${reloadNonce}`,
    endpoint: "/v1/admin/videos",
    baseQuery,
    pageSize: 50,
    maxLimit: 500,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    notFoundMessage: "Publish request queue isn’t available yet.",
    onUnauthorized,
    onForbidden,
    extractItems: extractVideoItems,
  });

  const selectedIds = useMemo(
    () => Object.entries(selectedById).flatMap(([id, on]) => (on ? [id] : [])),
    [selectedById],
  );

  const pendingSelectedIds = useMemo(() => {
    const itemsById = new Map(list.items.map((it) => [it.videoId, it]));
    return selectedIds.filter((id) =>
      isPendingPublishRequest(itemsById.get(id)?.publishRequestStatus),
    );
  }, [list.items, selectedIds]);

  const toggleSelectAllLoaded = useCallback(() => {
    const anySelected = list.items.some((it) => selectedById[it.videoId]);
    if (anySelected) {
      setSelectedById((prev) => {
        const next = { ...prev };
        for (const it of list.items) delete next[it.videoId];
        return next;
      });
      return;
    }
    setSelectedById((prev) => {
      const next = { ...prev };
      for (const it of list.items) next[it.videoId] = true;
      return next;
    });
  }, [list.items, selectedById]);

  const postPublishRequestAction = useCallback(
    async (videoId: string, action: "approve" | "reject", reason?: string) => {
      if (!authHeader) return;

      const endpoint =
        action === "approve"
          ? `/v1/admin/videos/${encodeURIComponent(videoId)}/approve-publish-request`
          : `/v1/admin/videos/${encodeURIComponent(videoId)}/reject-publish-request`;

      const res = await fetch(apiPath(endpoint), {
        method: "POST",
        headers: {
          accept: "application/json",
          Authorization: authHeader,
          ...(action === "reject" ? { "content-type": "application/json" } : {}),
        },
        body:
          action === "reject" && reason?.trim()
            ? JSON.stringify({ reason: reason.trim() })
            : action === "reject"
              ? JSON.stringify({})
              : undefined,
      });

      if (res.status === 401) throw new Error("UNAUTHORIZED");
      if (res.status === 403) throw new Error("FORBIDDEN");
      if (res.status === 404) throw new Error("NOT_FOUND");
      if (res.status === 409) throw new Error("NO_PENDING_REQUEST");
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
    },
    [authHeader],
  );

  const runApprove = useCallback(
    async (videoId: string) => {
      if (!authHeader) return;
      if (busyById[videoId] || bulkBusy) return;
      setBusyById((prev) => ({ ...prev, [videoId]: true }));
      try {
        await postPublishRequestAction(videoId, "approve");
        toast({ variant: "success", title: "Request approved." });
        setReloadNonce((n) => n + 1);
      } catch (e) {
        const msg = (e as Error).message || "Approve failed";
        if (msg === "UNAUTHORIZED") {
          onUnauthorized();
          return;
        }
        if (msg === "FORBIDDEN") {
          setForbidden(true);
          return;
        }
        toast({ variant: "error", title: "Approve failed.", description: msg });
      } finally {
        setBusyById((prev) => ({ ...prev, [videoId]: false }));
      }
    },
    [authHeader, bulkBusy, busyById, onUnauthorized, postPublishRequestAction, toast],
  );

  const openReject = useCallback((ids: string[]) => {
    setRejectIds(ids);
    setRejectReason("");
    setRejectOpen(true);
  }, []);

  const runBulkApprove = useCallback(async () => {
    if (!authHeader) return;
    if (bulkBusy) return;
    if (pendingSelectedIds.length === 0) {
      toast({ variant: "info", title: "No pending requests selected." });
      return;
    }

    setBulkBusy(true);
    try {
      const { ok, errors } = await runWithConcurrency(
        pendingSelectedIds,
        async (videoId) => {
          await postPublishRequestAction(videoId, "approve");
        },
        BULK_CONCURRENCY,
      );

      if (errors.some((e) => e === "UNAUTHORIZED")) {
        onUnauthorized();
        return;
      }
      if (errors.some((e) => e === "FORBIDDEN")) {
        setForbidden(true);
        return;
      }

      setSelectedById({});
      setReloadNonce((n) => n + 1);
      toast({
        variant: errors.length ? "info" : "success",
        title: errors.length ? "Bulk approve completed with warnings." : "Bulk approve completed.",
        description: `Approved ${ok}. Failed ${errors.length}.`,
        durationMs: 6000,
      });
    } finally {
      setBulkBusy(false);
    }
  }, [authHeader, bulkBusy, onUnauthorized, pendingSelectedIds, postPublishRequestAction, toast]);

  const runBulkReject = useCallback(async () => {
    if (!authHeader) return;
    if (bulkBusy) return;
    if (pendingSelectedIds.length === 0) {
      toast({ variant: "info", title: "No pending requests selected." });
      return;
    }
    openReject(pendingSelectedIds);
  }, [authHeader, bulkBusy, openReject, pendingSelectedIds, toast]);

  const confirmReject = useCallback(async () => {
    if (!authHeader) return;
    if (bulkBusy) return;
    if (rejectIds.length === 0) return;

    setBulkBusy(true);
    try {
      const { ok, errors } = await runWithConcurrency(
        rejectIds,
        async (videoId) => {
          await postPublishRequestAction(videoId, "reject", rejectReason);
        },
        BULK_CONCURRENCY,
      );

      if (errors.some((e) => e === "UNAUTHORIZED")) {
        onUnauthorized();
        return;
      }
      if (errors.some((e) => e === "FORBIDDEN")) {
        setForbidden(true);
        return;
      }

      setRejectOpen(false);
      setRejectIds([]);
      setRejectReason("");
      setSelectedById({});
      setReloadNonce((n) => n + 1);
      toast({
        variant: errors.length ? "info" : "success",
        title: errors.length ? "Bulk reject completed with warnings." : "Bulk reject completed.",
        description: `Rejected ${ok}. Failed ${errors.length}.`,
        durationMs: 6000,
      });
    } finally {
      setBulkBusy(false);
    }
  }, [authHeader, bulkBusy, onUnauthorized, postPublishRequestAction, rejectIds, rejectReason, toast]);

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
          <h1 className="text-2xl font-semibold tracking-tight">Publish requests</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Review creator publish/unpublish requests and approve or reject them.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/audit-log"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Audit log
          </Link>
          <Link href="/admin" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Back to Admin
          </Link>
        </div>
      </div>

      <div className="grid gap-3 rounded-2xl border border-border bg-surface p-4">
        <form
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            const el = e.currentTarget.querySelector("input");
            const value = el && "value" in el ? String(el.value ?? "") : "";
            setUrlState({ q: value, publishRequestStatus });
          }}
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
        >
          <label className="grid gap-1 sm:w-72">
            <span className="text-xs font-medium text-muted-foreground">Request filter</span>
            <select
              value={publishRequestStatus}
              onChange={(e) =>
                setUrlState({
                  q,
                  publishRequestStatus: normalizePublishRequestStatus(e.target.value),
                })
              }
              className={ui.control.base}
            >
              <option value="any">Any request (incl. rejected)</option>
              <option value="publish_requested">Publish requested</option>
              <option value="unpublish_requested">Unpublish requested</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>

          <label className="grid flex-1 gap-1">
            <span className="text-xs font-medium text-muted-foreground">Search</span>
            <input
              defaultValue={q}
              placeholder="Search title or description…"
              className={ui.control.base}
            />
          </label>

          <button type="submit" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
            Apply
          </button>
        </form>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={toggleSelectAllLoaded}
              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              disabled={bulkBusy}
            >
              Select loaded
            </button>
            <span>
              Selected: <span className="font-semibold text-foreground">{selectedIds.length}</span>
              {pendingSelectedIds.length !== selectedIds.length ? (
                <span className="ml-2">
                  Pending:{" "}
                  <span className="font-semibold text-foreground">{pendingSelectedIds.length}</span>
                </span>
              ) : null}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void runBulkApprove()}
              disabled={bulkBusy || pendingSelectedIds.length === 0}
              className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
            >
              {bulkBusy ? "Working…" : "Bulk approve"}
            </button>
            <button
              type="button"
              onClick={() => void runBulkReject()}
              disabled={bulkBusy || pendingSelectedIds.length === 0}
              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
            >
              {bulkBusy ? "Working…" : "Bulk reject"}
            </button>
          </div>
        </div>
      </div>

      {list.loading ? (
        <div className={cx("h-44", ui.skeleton)} />
      ) : list.error ? (
        <ErrorState
          title="Couldn’t load publish requests"
          message={list.error}
          actions={
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Retry
            </button>
          }
        />
      ) : list.items.length === 0 ? (
        <EmptyState
          title="No requests"
          description="No publish requests matched your current filters."
          actions={
            <button
              type="button"
              onClick={() => setUrlState({ q: "", publishRequestStatus: "any" })}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Clear filters
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-2xl border border-border bg-surface">
            <div className="hidden grid-cols-12 gap-2 border-b border-border px-4 py-3 text-xs font-semibold text-muted-foreground sm:grid">
              <div className="col-span-1">Sel</div>
              <div className="col-span-3">Video</div>
              <div className="col-span-3">Creator</div>
              <div className="col-span-2">Requested</div>
              <div className="col-span-3">Status</div>
            </div>
            <div className="divide-y divide-border">
              {list.items.map((v) => {
                const requestStatus = v.publishRequestStatus ?? "";
                const pending = isPendingPublishRequest(requestStatus);
                const busy = Boolean(busyById[v.videoId]) || bulkBusy;
                const selectedRow = Boolean(selectedById[v.videoId]);
                const creator = v.creatorDisplayName || v.creatorUserId || "—";
                const requestedAt = v.publishRequestedAt ? formatWhen(v.publishRequestedAt) : null;

                return (
                  <div
                    key={v.videoId}
                    className="grid gap-3 p-4 sm:grid-cols-12 sm:items-center sm:gap-2"
                  >
                    <div className="sm:col-span-1">
                      <label className="inline-flex items-center gap-2">
                        <span className="sr-only">Select request</span>
                        <input
                          type="checkbox"
                          checked={selectedRow}
                          onChange={(e) =>
                            setSelectedById((prev) => ({
                              ...prev,
                              [v.videoId]: e.target.checked,
                            }))
                          }
                          disabled={busy}
                          className="size-4 rounded border border-border bg-surface/80 accent-[color:var(--accent)]"
                        />
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelected(v)}
                      className="grid gap-2 text-left sm:col-span-3 sm:grid-cols-[4.5rem,1fr]"
                    >
                      <div className="overflow-hidden rounded-xl border border-border">
                        <VideoCover thumbnailUrl={v.thumbnailUrl ?? null} status={v.status} showStatus />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">{v.title || "—"}</div>
                        <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {v.description || "—"}
                        </div>
                      </div>
                    </button>

                    <div className="sm:col-span-3">
                      <div className="text-sm font-medium">{creator}</div>
                      <div className="mt-1 font-mono text-xs text-muted-foreground">
                        {v.creatorUserId || "—"}
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <div className="text-xs text-muted-foreground">{requestedAt || "—"}</div>
                      {v.publishRequestNote ? (
                        <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          Note: {v.publishRequestNote}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:col-span-3 sm:justify-end">
                      <span
                        className={cx(
                          "rounded-full border px-2 py-1 text-[10px] font-semibold",
                          requestBadgeClass(requestStatus),
                        )}
                      >
                        {requestLabel(requestStatus)}
                      </span>
                      <button
                        type="button"
                        className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
                        disabled={!pending || busy}
                        onClick={() => void runApprove(v.videoId)}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                        disabled={!pending || busy}
                        onClick={() => openReject([v.videoId])}
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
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

      {selected ? (
        <div
          className="fixed inset-0 z-40 bg-black/40 p-4"
          role="presentation"
          onClick={() => setSelected(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Publish request details"
            className="mx-auto w-full max-w-3xl rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Request details</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Review the request and approve or reject it.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Close
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="overflow-hidden rounded-2xl border border-border sm:row-span-2">
                <VideoCover thumbnailUrl={selected.thumbnailUrl ?? null} status={selected.status} showStatus />
              </div>

              <div className="rounded-xl border border-border bg-surface-2 p-3">
                <div className="text-xs font-medium text-muted-foreground">Video</div>
                <div className="mt-1 truncate text-sm font-semibold">{selected.title || "—"}</div>
                <div className="mt-1 line-clamp-3 text-xs text-muted-foreground">
                  {selected.description || "—"}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Link
                    href={`/watch/${encodeURIComponent(selected.videoId)}`}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Open
                  </Link>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface-2 p-3">
                <div className="text-xs font-medium text-muted-foreground">Request</div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span
                    className={cx(
                      "rounded-full border px-2 py-1 text-[10px] font-semibold",
                      requestBadgeClass(selected.publishRequestStatus),
                    )}
                  >
                    {requestLabel(selected.publishRequestStatus)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {selected.publishRequestedAt ? formatWhen(selected.publishRequestedAt) : "—"}
                  </span>
                </div>
                {selected.publishRequestNote ? (
                  <div className="mt-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
                    {selected.publishRequestNote}
                  </div>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
                    disabled={!isPendingPublishRequest(selected.publishRequestStatus) || bulkBusy}
                    onClick={() => void runApprove(selected.videoId)}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    disabled={!isPendingPublishRequest(selected.publishRequestStatus) || bulkBusy}
                    onClick={() => openReject([selected.videoId])}
                  >
                    Reject
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface-2 p-3 sm:col-span-2">
                <div className="text-xs font-medium text-muted-foreground">Creator</div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  <div className="text-sm font-medium">{selected.creatorDisplayName || "—"}</div>
                  <div className="font-mono text-xs text-muted-foreground">
                    {selected.creatorUserId || "—"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {rejectOpen ? (
        <div
          className="fixed inset-0 z-50 bg-black/40 p-4"
          role="presentation"
          onClick={() => setRejectOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Reject publish requests"
            className="mx-auto w-full max-w-xl rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Reject request</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  This will mark the request as rejected (reason optional).
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRejectOpen(false)}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Close
              </button>
            </div>

            <label className="mt-4 grid gap-1">
              <span className="text-xs font-medium text-muted-foreground">Reason (optional)</span>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className={cx(ui.control.base, "min-h-24")}
                placeholder="Optional reason shown to creators…"
              />
            </label>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectOpen(false)}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                disabled={bulkBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmReject()}
                className={cx(ui.button.base, ui.button.destructive, ui.button.sm)}
                disabled={bulkBusy || rejectIds.length === 0}
              >
                {bulkBusy ? "Rejecting…" : `Reject ${rejectIds.length}`}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
