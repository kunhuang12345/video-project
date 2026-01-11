"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";

type ServerKeyResponse = { publicKey?: unknown };

type PushSubscriptionApiItem = {
  id?: unknown;
  endpoint?: unknown;
  enabled?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
};

type PushSubscriptionItem = {
  id: string;
  endpoint: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function normalizeSubscriptions(data: unknown): PushSubscriptionItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const items = Array.isArray(raw.items) ? raw.items : [];
  return items.flatMap((it): PushSubscriptionItem[] => {
    if (!it || typeof it !== "object") return [];
    const obj = it as PushSubscriptionApiItem;
    const id = typeof obj.id === "string" ? obj.id : null;
    const endpoint = typeof obj.endpoint === "string" ? obj.endpoint : null;
    if (!id || !endpoint) return [];
    const enabled = obj.enabled === true;
    const createdAt = typeof obj.createdAt === "string" ? obj.createdAt : "";
    const updatedAt = typeof obj.updatedAt === "string" ? obj.updatedAt : "";
    return [{ id, endpoint, enabled, createdAt, updatedAt }];
  });
}

function pushSupported(): boolean {
  if (typeof window === "undefined") return false;
  if (!("Notification" in window)) return false;
  if (!("serviceWorker" in navigator)) return false;
  if (!("PushManager" in window)) return false;
  return true;
}

async function findPushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const regs = await navigator.serviceWorker.getRegistrations();
  const found = regs.find((r) => {
    const url = r.active?.scriptURL ?? r.installing?.scriptURL ?? r.waiting?.scriptURL ?? "";
    return url.endsWith("/push-sw.js");
  });
  return found ?? null;
}

export default function PushSettingsClient() {
  const router = useRouter();
  const { toast } = useToast();

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  const settingsPath = "/settings/push";

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    toast({ variant: "error", title: "Please log in again." });
    router.replace(loginHref(settingsPath));
  }, [router, toast]);

  const [serverKey, setServerKey] = useState<string | null>(null);
  const [serverLoading, setServerLoading] = useState(true);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        setServerLoading(true);
        setServerError(null);
        const res = await fetch(apiPath("/v1/push/public-key"), {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });

        if (res.status === 404) {
          setServerKey(null);
          return;
        }

        if (!res.ok) throw new Error(`Server check failed: ${res.status}`);
        const data = (await res.json()) as ServerKeyResponse;
        const key = typeof data.publicKey === "string" ? data.publicKey : null;
        if (!key) throw new Error("Server key missing.");
        setServerKey(key);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setServerError((e as Error).message || "Failed to check server config");
        setServerKey(null);
      } finally {
        setServerLoading(false);
      }
    })();
    return () => ac.abort();
  }, []);

  const serverConfigured = Boolean(serverKey);

  const [items, setItems] = useState<PushSubscriptionItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemsError, setItemsError] = useState<string | null>(null);

  const [localEndpoint, setLocalEndpoint] = useState<string | null>(null);
  const [localLoading, setLocalLoading] = useState(false);
  const [permission, setPermission] = useState<string>(() => {
    if (typeof window === "undefined") return "unknown";
    if (!("Notification" in window)) return "unsupported";
    return Notification.permission;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("Notification" in window)) return;
    queueMicrotask(() => setPermission(Notification.permission));
  }, []);

  const refreshLocal = useCallback(async () => {
    if (!pushSupported()) return;
    setLocalLoading(true);
    try {
      const reg = await findPushRegistration();
      if (!reg) {
        setLocalEndpoint(null);
        return;
      }
      const sub = await reg.pushManager.getSubscription();
      setLocalEndpoint(sub?.endpoint ?? null);
    } catch {
      setLocalEndpoint(null);
    } finally {
      setLocalLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshLocal();
  }, [refreshLocal]);

  const refreshList = useCallback(async () => {
    if (!authHeader) return;
    if (!serverConfigured) return;

    setItemsLoading(true);
    setItemsError(null);
    try {
      const res = await fetch(apiPath("/v1/me/push-subscriptions"), {
        headers: { accept: "application/json", Authorization: authHeader },
      });

      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      if (res.status === 404) {
        setItems([]);
        return;
      }
      if (!res.ok) throw new Error(`Load failed: ${res.status}`);

      const data = (await res.json()) as unknown;
      setItems(normalizeSubscriptions(data));
    } catch (e) {
      setItemsError((e as Error).message || "Failed to load subscriptions");
    } finally {
      setItemsLoading(false);
    }
  }, [authHeader, onUnauthorized, serverConfigured]);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  const currentItemId = useMemo(() => {
    if (!localEndpoint) return null;
    const found = items.find((it) => it.endpoint === localEndpoint);
    return found?.id ?? null;
  }, [items, localEndpoint]);

  const enableBusyKey = "vedio.push.enable.busy";
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const busy = Boolean(busyKey);

  const onEnableThisDevice = useCallback(async () => {
    if (!serverKey) {
      toast({
        variant: "error",
        title: "Push not configured.",
        description: "This server doesn’t have push enabled.",
      });
      return;
    }
    if (!authHeader) {
      router.push(loginHref(settingsPath));
      return;
    }
    if (!pushSupported()) {
      toast({
        variant: "error",
        title: "Push not supported.",
        description: "This browser doesn’t support Web Push.",
      });
      return;
    }
    if (
      !window.isSecureContext &&
      window.location.hostname !== "localhost" &&
      window.location.hostname !== "127.0.0.1"
    ) {
      toast({
        variant: "error",
        title: "Requires HTTPS.",
        description: "Web Push requires a secure context (HTTPS).",
      });
      return;
    }

    if (busy) return;
    setBusyKey(enableBusyKey);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        toast({ variant: "error", title: "Permission not granted." });
        return;
      }

      const reg = await navigator.serviceWorker.register("/push-sw.js");
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToUint8Array(serverKey),
        }));

      const json = sub.toJSON() as unknown as { endpoint?: unknown; keys?: unknown };
      const endpoint = typeof json.endpoint === "string" ? json.endpoint : sub.endpoint;
      const keys =
        json.keys && typeof json.keys === "object"
          ? (json.keys as Record<string, unknown>)
          : null;
      const p256dh = typeof keys?.p256dh === "string" ? (keys.p256dh as string) : null;
      const auth = typeof keys?.auth === "string" ? (keys.auth as string) : null;
      if (!endpoint || !p256dh || !auth) throw new Error("Subscription keys missing.");

      const res = await fetch(apiPath("/v1/me/push-subscriptions"), {
        method: "POST",
        headers: {
          accept: "application/json",
          Authorization: authHeader,
          "content-type": "application/json",
        },
        body: JSON.stringify({ endpoint, keys: { p256dh, auth }, enabled: true }),
      });

      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      if (!res.ok) throw new Error(`Enable failed: ${res.status}`);

      toast({ variant: "info", title: "Push enabled on this device." });
      await refreshLocal();
      await refreshList();
    } catch (e) {
      toast({
        variant: "error",
        title: "Enable failed.",
        description: (e as Error).message || "Couldn’t enable push",
      });
    } finally {
      setBusyKey(null);
    }
  }, [authHeader, busy, onUnauthorized, refreshList, refreshLocal, router, serverKey, toast]);

  const onToggleEnabled = useCallback(
    async (id: string, enabled: boolean) => {
      if (!authHeader) return;
      if (busy) return;
      setBusyKey(`toggle:${id}`);
      try {
        const res = await fetch(apiPath(`/v1/me/push-subscriptions/${encodeURIComponent(id)}`), {
          method: "PATCH",
          headers: {
            accept: "application/json",
            Authorization: authHeader,
            "content-type": "application/json",
          },
          body: JSON.stringify({ enabled }),
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }
        if (res.status === 404) {
          await refreshList();
          return;
        }
        if (!res.ok) throw new Error(`Update failed: ${res.status}`);

        setItems((prev) => prev.map((it) => (it.id === id ? { ...it, enabled } : it)));
      } catch (e) {
        toast({
          variant: "error",
          title: "Update failed.",
          description: (e as Error).message || "Couldn’t update subscription",
        });
      } finally {
        setBusyKey(null);
      }
    },
    [authHeader, busy, onUnauthorized, refreshList, toast],
  );

  const onDelete = useCallback(
    async (id: string) => {
      if (!authHeader) return;
      if (busy) return;
      if (!confirm("Delete this push subscription?")) return;

      setBusyKey(`delete:${id}`);
      try {
        const existing = items.find((it) => it.id === id) ?? null;
        const res = await fetch(apiPath(`/v1/me/push-subscriptions/${encodeURIComponent(id)}`), {
          method: "DELETE",
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }
        if (!res.ok && res.status !== 204) throw new Error(`Delete failed: ${res.status}`);

        setItems((prev) => prev.filter((it) => it.id !== id));

        if (existing && existing.endpoint === localEndpoint) {
          try {
            const reg = await findPushRegistration();
            const sub = reg ? await reg.pushManager.getSubscription() : null;
            if (sub && sub.endpoint === existing.endpoint) await sub.unsubscribe();
          } catch {
            // ignore
          }
          await refreshLocal();
        }
      } catch (e) {
        toast({
          variant: "error",
          title: "Delete failed.",
          description: (e as Error).message || "Couldn’t delete subscription",
        });
      } finally {
        setBusyKey(null);
      }
    },
    [authHeader, busy, items, localEndpoint, onUnauthorized, refreshLocal, toast],
  );

  const onSendTest = useCallback(async () => {
    if (!authHeader) return;
    if (busy) return;
    setBusyKey("test");
    try {
      const res = await fetch(apiPath("/v1/me/push-subscriptions/send-test-notification"), {
        method: "POST",
        headers: {
          accept: "application/json",
          Authorization: authHeader,
          "content-type": "application/json",
        },
        body: JSON.stringify(currentItemId ? { subscriptionId: currentItemId } : {}),
      });

      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      if (res.status === 404) throw new Error("PUSH_NOT_CONFIGURED");
      if (!res.ok) throw new Error(`Send failed: ${res.status}`);

      const data = (await res.json()) as unknown as Record<string, unknown>;
      const attempted = typeof data.attempted === "number" ? data.attempted : null;
      const sent = typeof data.sent === "number" ? data.sent : null;
      const failed = typeof data.failed === "number" ? data.failed : null;
      const goneDeleted = typeof data.goneDeleted === "number" ? data.goneDeleted : null;
      toast({
        variant: "info",
        title: "Test sent.",
        description:
          attempted == null
            ? undefined
            : `Attempted ${attempted}; sent ${sent ?? 0}; failed ${failed ?? 0}; cleaned up ${goneDeleted ?? 0}.`,
      });

      await refreshList();
    } catch (e) {
      const msg = (e as Error).message;
      toast({
        variant: "error",
        title: "Test failed.",
        description: msg === "PUSH_NOT_CONFIGURED" ? "Push isn’t configured on this server." : msg,
      });
    } finally {
      setBusyKey(null);
    }
  }, [authHeader, busy, currentItemId, onUnauthorized, refreshList, toast]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Push notifications</h1>
          <p className="text-sm text-muted-foreground">Opt-in notifications for this device.</p>
        </div>
        <Link href="/settings" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
          Back
        </Link>
      </div>

      {serverLoading ? (
        <div className={cx("h-24", ui.skeleton)} />
      ) : serverError ? (
        <div className={cx(ui.banner.base, ui.banner.error)}>{serverError}</div>
      ) : !serverConfigured ? (
        <div className={cx(ui.banner.base, ui.banner.info)}>
          Push isn’t configured on this server yet.
        </div>
      ) : null}

      <div className={cx(ui.banner.base, ui.banner.info)}>
        <div className="font-medium">Status</div>
        <div className="mt-1 text-sm text-muted-foreground">
          Browser:{" "}
          {pushSupported() ? (
            <span className="text-foreground">supported</span>
          ) : (
            <span className="text-foreground">not supported</span>
          )}
          {" · "}
          Permission: <span className="text-foreground">{permission}</span>
          {" · "}
          This device:{" "}
          <span className="text-foreground">
            {localLoading ? "checking…" : localEndpoint ? "subscribed" : "not subscribed"}
          </span>
        </div>
      </div>

      {!token ? (
        <div className={cx(ui.banner.base, ui.banner.info)}>
          <div className="font-medium">Log in required</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Log in to enable and manage push subscriptions.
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

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
          onClick={() => void onEnableThisDevice()}
          disabled={!token || !serverConfigured || busy || permission === "denied"}
        >
          {busyKey === enableBusyKey ? "Enabling…" : "Enable on this device"}
        </button>
        <button
          type="button"
          className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          onClick={() => void onSendTest()}
          disabled={!token || !serverConfigured || busy || !currentItemId}
          title={!currentItemId ? "Enable this device first" : undefined}
        >
          {busyKey === "test" ? "Sending…" : "Send test"}
        </button>
        <button
          type="button"
          className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          onClick={() => void refreshList()}
          disabled={!token || !serverConfigured || busy || itemsLoading}
        >
          Refresh
        </button>
      </div>

      {itemsLoading ? (
        <div className="space-y-3">
          <div className={cx("h-20", ui.skeleton)} />
          <div className={cx("h-20", ui.skeleton)} />
        </div>
      ) : itemsError ? (
        <div className={cx(ui.banner.base, ui.banner.error)}>{itemsError}</div>
      ) : (
        <div className="space-y-3">
          <div className="text-sm font-semibold">Subscriptions</div>
          {items.length === 0 ? (
            <div className="text-sm text-muted-foreground">No subscriptions yet.</div>
          ) : (
            <div className="space-y-3">
              {items.map((it) => {
                const origin = (() => {
                  try {
                    return new URL(it.endpoint).origin;
                  } catch {
                    return it.endpoint;
                  }
                })();
                const isThisDevice = localEndpoint === it.endpoint;
                const rowBusy =
                  busyKey === `toggle:${it.id}` || busyKey === `delete:${it.id}`;

                return (
                  <div
                    key={it.id}
                    className="rounded-2xl border border-border bg-surface p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="text-sm font-semibold">{origin}</div>
                          {isThisDevice ? (
                            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted-foreground">
                              This device
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 break-all text-xs text-muted-foreground">
                          {it.endpoint}
                        </div>
                        {it.updatedAt ? (
                          <div className="mt-2 text-xs text-muted-foreground">
                            Updated{" "}
                            {(() => {
                              try {
                                return new Date(it.updatedAt).toLocaleString();
                              } catch {
                                return it.updatedAt;
                              }
                            })()}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <label className="flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm">
                          <input
                            type="checkbox"
                            className={ui.control.checkbox}
                            checked={it.enabled}
                            disabled={busy || rowBusy}
                            onChange={(e) => void onToggleEnabled(it.id, e.target.checked)}
                          />
                          <span>Enabled</span>
                        </label>
                        <button
                          type="button"
                          className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                          disabled={busy || rowBusy}
                          onClick={() => void onDelete(it.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

