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

  const [token, setToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);
  const [selected, setSelected] = useState<AuditLogItem | null>(null);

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
    return params.toString();
  }, [q]);

  const list = useHybridList<AuditLogItem>({
    enabled: Boolean(authHeader),
    key: `audit-log:${q}`,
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
    (nextQ: string) => {
      const sp = new URLSearchParams();
      if (nextQ.trim()) sp.set("q", nextQ.trim());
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
          const el = e.currentTarget.querySelector("input");
          const value = el && "value" in el ? String(el.value ?? "") : "";
          setUrlState(value);
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <input
          defaultValue={q}
          placeholder="Search (action, target, actor)…"
          className={cx(ui.control.base, "sm:flex-1")}
          aria-label="Search audit log"
        />
        <button type="submit" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
          Search
        </button>
        {q ? (
          <button
            type="button"
            onClick={() => setUrlState("")}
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
