"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { formatWhen } from "@/lib/formatWhen";
import { useHybridList } from "@/lib/hybridList";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";

type AuditLogItem = {
  id: string;
  actorUserId: string;
  action: string;
  targetType: string;
  targetId: string;
  metaJson: unknown;
  createdAt: string;
};

const ACTION_FACETS = [
  "publish_request.approve",
  "publish_request.reject",
  "video.publish",
  "video.unpublish",
  "video.delete",
  "video.hide",
  "video.unhide",
  "invite_code.create",
  "invite_code.revoke",
  "tag_bundle.create",
  "tag_bundle.update",
  "tag_bundle.delete",
] as const;

const TARGET_TYPE_FACETS = ["video", "invite_code", "tag_bundle"] as const;

function extractAuditItems(data: unknown): AuditLogItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const items = Array.isArray(raw.items) ? raw.items : [];
  return items.flatMap((it) => {
    if (!it || typeof it !== "object") return [];
    const obj = it as Record<string, unknown>;
    const id = typeof obj.id === "string" ? obj.id : "";
    const actorUserId = typeof obj.actorUserId === "string" ? obj.actorUserId : "";
    const action = typeof obj.action === "string" ? obj.action : "";
    const targetType = typeof obj.targetType === "string" ? obj.targetType : "";
    const targetId = typeof obj.targetId === "string" ? obj.targetId : "";
    const createdAt = typeof obj.createdAt === "string" ? obj.createdAt : "";
    if (!id || !createdAt) return [];
    return [
      {
        id,
        actorUserId,
        action,
        targetType,
        targetId,
        metaJson: obj.metaJson ?? obj.meta_json ?? null,
        createdAt,
      },
    ];
  });
}

function formatMeta(meta: unknown): string {
  if (meta == null) return "—";
  try {
    const txt = JSON.stringify(meta);
    if (txt.length <= 140) return txt;
    return `${txt.slice(0, 140)}…`;
  } catch {
    return "—";
  }
}

function formatMetaDetail(meta: unknown): string {
  if (meta == null) return "—";
  if (typeof meta === "string") return meta;
  if (typeof meta === "number" || typeof meta === "boolean") return String(meta);
  try {
    return JSON.stringify(meta, null, 2);
  } catch {
    return "—";
  }
}

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

export default function AuditLogClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const q = (searchParams.get("q") ?? "").trim();
  const action = (searchParams.get("action") ?? "").trim();
  const targetType = (searchParams.get("targetType") ?? "").trim();

  const [token, setToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);
  const [selected, setSelected] = useState<AuditLogItem | null>(null);

  useEffect(() => {
    setSelected(null);
  }, [action, q, targetType]);

  useEffect(() => {
    queueMicrotask(() => {
      const stored = getStoredAuthToken();
      if (!stored) {
        setAuthChecked(true);
        router.replace(loginHref("/admin/audit-log"));
        return;
      }
      setToken(stored);
      setAuthChecked(true);
    });
  }, [router]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref("/admin/audit-log"));
  }, [router]);

  const [forbidden, setForbidden] = useState(false);
  const onForbidden = useCallback(() => setForbidden(true), []);

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (action) params.set("action", action.slice(0, 200));
    if (targetType) params.set("targetType", targetType.slice(0, 200));
    return params.toString();
  }, [action, q, targetType]);

  const list = useHybridList<AuditLogItem>({
    enabled: Boolean(authHeader),
    key: `audit-log:${q}:${action}:${targetType}`,
    endpoint: "/v1/admin/audit-log",
    baseQuery,
    pageSize: 50,
    maxLimit: 500,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    notFoundMessage: "Audit log isn’t available yet.",
    onUnauthorized,
    onForbidden,
    extractItems: extractAuditItems,
  });

  const setUrlState = useCallback(
    (args: { q: string; action: string; targetType: string }) => {
      const sp = new URLSearchParams();
      if (args.q.trim()) sp.set("q", args.q.trim());
      if (args.action.trim()) sp.set("action", args.action.trim());
      if (args.targetType.trim()) sp.set("targetType", args.targetType.trim());
      const qs = sp.toString();
      router.replace(qs ? `/admin/audit-log?${qs}` : "/admin/audit-log");
    },
    [router],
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
          <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sensitive admin actions (publish/unpublish/delete, invites, role changes).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Back to Admin
          </Link>
        </div>
      </div>

      <form
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const nextQ = String(fd.get("q") ?? "");
          const nextAction = String(fd.get("action") ?? "");
          const nextTargetType = String(fd.get("targetType") ?? "");
          setUrlState({ q: nextQ, action: nextAction, targetType: nextTargetType });
        }}
        className="grid gap-2 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-12 sm:items-end"
      >
        <label className="grid gap-1 sm:col-span-3">
          <span className="text-xs font-medium text-muted-foreground">Action</span>
          <input
            name="action"
            defaultValue={action}
            list="audit-action-facets"
            placeholder="e.g. publish_request.approve"
            className={ui.control.base}
          />
          <datalist id="audit-action-facets">
            {ACTION_FACETS.map((it) => (
              <option key={it} value={it} />
            ))}
          </datalist>
        </label>

        <label className="grid gap-1 sm:col-span-3">
          <span className="text-xs font-medium text-muted-foreground">Target type</span>
          <input
            name="targetType"
            defaultValue={targetType}
            list="audit-target-type-facets"
            placeholder="e.g. video"
            className={ui.control.base}
          />
          <datalist id="audit-target-type-facets">
            {TARGET_TYPE_FACETS.map((it) => (
              <option key={it} value={it} />
            ))}
          </datalist>
        </label>

        <label className="grid gap-1 sm:col-span-4">
          <span className="text-xs font-medium text-muted-foreground">Search</span>
          <input
            name="q"
            defaultValue={q}
            placeholder="Search action, target type, or target id…"
            className={ui.control.base}
            aria-label="Search audit log"
          />
        </label>

        <button type="submit" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
          Apply
        </button>

        {q || action || targetType ? (
          <button
            type="button"
            onClick={() => setUrlState({ q: "", action: "", targetType: "" })}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Clear
          </button>
        ) : null}
      </form>

      {list.loading ? (
        <div className={cx("h-44", ui.skeleton)} />
      ) : list.error ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Couldn’t load audit log</div>
          <div className="mt-1 text-sm text-muted-foreground">{list.error}</div>
        </div>
      ) : list.items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">No entries</div>
          <div className="mt-1 text-sm text-muted-foreground">
            No audit log entries matched your query.
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-border bg-surface">
            <div className="grid grid-cols-12 gap-2 border-b border-border bg-surface-2 px-4 py-2 text-xs font-medium text-muted-foreground">
              <div className="col-span-2">When</div>
              <div className="col-span-2">Actor</div>
              <div className="col-span-3">Action</div>
              <div className="col-span-3">Target</div>
              <div className="col-span-2">Meta</div>
            </div>
            <div className="divide-y divide-border">
              {list.items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setSelected(it)}
                  className="grid w-full grid-cols-12 gap-2 px-4 py-3 text-left text-xs transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="col-span-2 text-muted-foreground">
                    {formatWhen(it.createdAt) ?? it.createdAt}
                  </div>
                  <div className="col-span-2 font-mono text-muted-foreground">
                    {it.actorUserId || "—"}
                  </div>
                  <div className="col-span-3 font-medium">{it.action || "—"}</div>
                  <div className="col-span-3 text-muted-foreground">
                    <span className="font-mono">{it.targetType || "—"}</span>
                    {it.targetId ? <span className="ml-2 font-mono">{it.targetId}</span> : null}
                  </div>
                  <div className="col-span-2 text-muted-foreground">{formatMeta(it.metaJson)}</div>
                </button>
              ))}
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
            aria-label="Audit log entry details"
            className="mx-auto w-full max-w-3xl rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Audit log entry</div>
                <div className="mt-1 text-xs text-muted-foreground">Full metadata and identifiers.</div>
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
              <div className="rounded-xl border border-border bg-surface-2 p-3">
                <div className="text-xs font-medium text-muted-foreground">When</div>
                <div className="mt-1 text-sm">{formatWhen(selected.createdAt) ?? selected.createdAt}</div>
              </div>
              <div className="rounded-xl border border-border bg-surface-2 p-3">
                <div className="text-xs font-medium text-muted-foreground">Entry ID</div>
                <div className="mt-1 break-all font-mono text-xs text-muted-foreground">{selected.id}</div>
              </div>
              <div className="rounded-xl border border-border bg-surface-2 p-3">
                <div className="text-xs font-medium text-muted-foreground">Actor</div>
                <div className="mt-1 break-all font-mono text-xs text-muted-foreground">
                  {selected.actorUserId || "—"}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-surface-2 p-3">
                <div className="text-xs font-medium text-muted-foreground">Action</div>
                <div className="mt-1 text-sm font-medium">{selected.action || "—"}</div>
              </div>
              <div className="rounded-xl border border-border bg-surface-2 p-3 sm:col-span-2">
                <div className="text-xs font-medium text-muted-foreground">Target</div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  <div className="font-mono text-xs text-muted-foreground">{selected.targetType || "—"}</div>
                  {selected.targetId ? (
                    <div className="font-mono text-xs text-muted-foreground">{selected.targetId}</div>
                  ) : null}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-surface-2 p-3 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium text-muted-foreground">Meta</div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(formatMetaDetail(selected.metaJson));
                      } catch {
                        // ignore
                      }
                    }}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Copy
                  </button>
                </div>
                <pre className="mt-2 max-h-[50vh] overflow-auto rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
                  {formatMetaDetail(selected.metaJson)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
