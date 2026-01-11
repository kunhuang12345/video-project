"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";

type CursorListResponse = { items?: unknown[]; videos?: unknown[]; nextCursor?: unknown };

type ExportPack = {
  version: 1;
  generatedAt: string;
  history: { items: unknown[]; truncated: boolean };
  likes: { items: unknown[]; truncated: boolean };
  watchLater: { items: unknown[]; truncated: boolean };
  errors: string[];
};

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function extractItems(data: unknown): unknown[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as CursorListResponse;
  if (Array.isArray(raw.items)) return raw.items;
  if (Array.isArray(raw.videos)) return raw.videos;
  return [];
}

function extractNextCursor(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const raw = data as CursorListResponse;
  return typeof raw.nextCursor === "string" ? raw.nextCursor : null;
}

async function fetchAllCursorPages(args: {
  endpoint: string;
  authHeader: string;
  maxItems: number;
}): Promise<{ items: unknown[]; truncated: boolean }> {
  const out: unknown[] = [];
  let cursor: string | null = null;

  while (out.length < args.maxItems) {
    const params = new URLSearchParams();
    params.set("limit", "50");
    if (cursor) params.set("cursor", cursor);
    const res = await fetch(apiPath(`${args.endpoint}?${params.toString()}`), {
      headers: { accept: "application/json", Authorization: args.authHeader },
    });
    if (res.status === 401 || res.status === 403) throw new Error("UNAUTHORIZED");
    if (!res.ok) throw new Error(`Request failed (${args.endpoint}): ${res.status}`);

    const data = (await res.json()) as unknown;
    const page = extractItems(data);
    out.push(...page);
    cursor = extractNextCursor(data);
    if (!cursor) return { items: out, truncated: false };
    if (page.length === 0) return { items: out, truncated: true };
  }

  return { items: out.slice(0, args.maxItems), truncated: true };
}

function downloadJson(filename: string, data: unknown) {
  const raw = JSON.stringify(data, null, 2);
  const blob = new Blob([raw], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function ExportDataClient() {
  const router = useRouter();
  const { toast } = useToast();

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const [lastPack, setLastPack] = useState<ExportPack | null>(null);

  const settingsPath = "/settings/export";

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref(settingsPath));
  }, [router]);

  const onDownload = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref(settingsPath));
      return;
    }
    if (busy) return;

    setBusy(true);
    setLastPack(null);

    const errors: string[] = [];
    try {
      setPhase("Fetching history…");
      const history = await fetchAllCursorPages({
        endpoint: "/v1/me/history",
        authHeader,
        maxItems: 2000,
      }).catch((e: unknown) => {
        errors.push((e as Error).message || "History export failed");
        return { items: [], truncated: false };
      });

      setPhase("Fetching likes…");
      const likes = await fetchAllCursorPages({
        endpoint: "/v1/me/likes",
        authHeader,
        maxItems: 2000,
      }).catch((e: unknown) => {
        errors.push((e as Error).message || "Likes export failed");
        return { items: [], truncated: false };
      });

      setPhase("Fetching watch later…");
      const watchLater = await fetchAllCursorPages({
        endpoint: "/v1/me/watch-later",
        authHeader,
        maxItems: 2000,
      }).catch((e: unknown) => {
        errors.push((e as Error).message || "Watch later export failed");
        return { items: [], truncated: false };
      });

      if (errors.some((e) => e === "UNAUTHORIZED")) {
        onUnauthorized();
        return;
      }

      const pack: ExportPack = {
        version: 1,
        generatedAt: new Date().toISOString(),
        history,
        likes,
        watchLater,
        errors,
      };

      setLastPack(pack);
      downloadJson(
        `vedio-export-${pack.generatedAt.replace(/[:.]/g, "-")}.json`,
        pack,
      );

      toast({
        variant: errors.length ? "info" : "success",
        title: errors.length ? "Export completed with warnings." : "Export downloaded.",
        description: errors.length ? `${errors.length} section(s) failed.` : undefined,
        durationMs: 6000,
      });
    } catch (e) {
      if ((e as Error).message === "UNAUTHORIZED") {
        onUnauthorized();
        return;
      }
      toast({
        variant: "error",
        title: "Export failed.",
        description: (e as Error).message || "Couldn’t export data",
      });
    } finally {
      setPhase(null);
      setBusy(false);
    }
  }, [authHeader, busy, onUnauthorized, router, settingsPath, toast]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Export data</h1>
          <p className="text-sm text-muted-foreground">
            Downloads a JSON pack of your History, Likes, and Watch later.
          </p>
        </div>
        <Link href="/settings" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
          Back
        </Link>
      </div>

      {!token ? (
        <div className={cx(ui.banner.base, ui.banner.info)}>
          <div className="font-medium">Log in required</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Log in to export your data.
          </div>
          <div className="mt-3">
            <Link
              href={loginHref(settingsPath)}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Log in
            </Link>
          </div>
        </div>
      ) : null}

      <div className="rounded-2xl border border-border bg-surface p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-muted-foreground">
            {busy ? (phase ?? "Working…") : "Ready."}
          </div>
          <button
            type="button"
            className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            onClick={() => void onDownload()}
            disabled={!token || busy}
          >
            {busy ? "Preparing…" : "Download JSON"}
          </button>
        </div>
      </div>

      {lastPack?.errors.length ? (
        <div className={cx(ui.banner.base, ui.banner.error)}>
          <div className="font-medium">Partial export</div>
          <div className="mt-2 space-y-1 text-sm text-muted-foreground">
            {lastPack.errors.map((e, i) => (
              <div key={i}>{e}</div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

