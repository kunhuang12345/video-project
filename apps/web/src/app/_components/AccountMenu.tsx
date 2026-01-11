"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";

function safeNextPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "/";
  if (!trimmed.startsWith("/")) return "/";
  if (trimmed.startsWith("//")) return "/";
  return trimmed;
}

function buildAuthHref(path: "/login" | "/register", nextPath: string): string {
  const params = new URLSearchParams();
  params.set("next", safeNextPath(nextPath));
  return `${path}?${params.toString()}`;
}

function UserIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M20 21a8 8 0 1 0-16 0"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function AccountMenu({
  nextPath,
  variant = "icon",
}: {
  nextPath: string;
  variant?: "icon" | "text";
}) {
  const router = useRouter();
  const { toast } = useToast();

  const detailsRef = useRef<HTMLDetailsElement | null>(null);

  const closeMenu = useCallback(() => {
    const el = detailsRef.current;
    if (el) el.open = false;
  }, []);

  const [token, setToken] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [open, setOpen] = useState(false);

  const refreshToken = useCallback(() => {
    setToken(getStoredAuthToken());
  }, []);

  useEffect(() => {
    queueMicrotask(() => refreshToken());
  }, [refreshToken]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onAuthChanged = () => refreshToken();
    const onStorage = (e: StorageEvent) => {
      if (e.key === null) return;
      if (e.key === "vedio.authToken.v1") refreshToken();
    };

    window.addEventListener("vedio:auth-token-changed", onAuthChanged);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("vedio:auth-token-changed", onAuthChanged);
      window.removeEventListener("storage", onStorage);
    };
  }, [refreshToken]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const root = detailsRef.current;
      if (!root) return;
      if (root.contains(e.target as Node)) return;
      closeMenu();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closeMenu, open]);

  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    if (!authHeader) {
      queueMicrotask(() => setIsAdmin(false));
      return;
    }

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath("/v1/auth/me"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          queueMicrotask(() => {
            setToken(null);
            setIsAdmin(false);
          });
          return;
        }

        if (!res.ok) {
          queueMicrotask(() => setIsAdmin(false));
          return;
        }

        const data = (await res.json()) as unknown;
        const user =
          data && typeof data === "object" && "user" in data
            ? (data as { user?: unknown }).user
            : null;
        const raw =
          user && typeof user === "object" ? (user as Record<string, unknown>) : null;
        const admin =
          raw &&
          (raw.isAdmin === true ||
            raw.is_admin === true ||
            raw.isAdmin === 1 ||
            raw.is_admin === 1);
        queueMicrotask(() => setIsAdmin(Boolean(admin)));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          queueMicrotask(() => setIsAdmin(false));
        }
      }
    })();

    return () => ac.abort();
  }, [authHeader]);

  const loginHref = useMemo(() => buildAuthHref("/login", nextPath), [nextPath]);
  const registerHref = useMemo(() => buildAuthHref("/register", nextPath), [nextPath]);

  const onLogout = useCallback(() => {
    const current = token;
    closeMenu();
    clearStoredAuthToken();
    queueMicrotask(() => {
      setToken(null);
      setIsAdmin(false);
    });
    router.replace("/");
    router.refresh();

    if (!current) return;
    fetch(apiPath("/v1/auth/logout"), {
      method: "POST",
      headers: { accept: "application/json", Authorization: bearerToken(current) },
    }).catch(() => {
      // ignore
    });

    toast({ variant: "info", title: "Logged out." });
  }, [closeMenu, router, toast, token]);

  const itemClass = cx(
    "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    "text-foreground hover:bg-surface-2 active:bg-surface-2/80",
  );

  return (
    <details
      ref={detailsRef}
      className="relative"
      onToggle={() => setOpen(Boolean(detailsRef.current?.open))}
    >
      <summary
        className={[
          "list-none [&::-webkit-details-marker]:hidden",
          variant === "icon"
            ? [
                "inline-flex size-10 items-center justify-center rounded-xl border border-border bg-surface text-foreground transition",
                "hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              ].join(" ")
            : cx(ui.button.base, ui.button.secondary, ui.button.sm),
        ].join(" ")}
        aria-label="Account menu"
      >
        {variant === "icon" ? <UserIcon className="size-5" /> : <span>Account</span>}
      </summary>

      <div
        className={[
          "absolute right-0 top-[calc(100%+0.5rem)] z-30 w-56 overflow-hidden rounded-2xl border border-border bg-surface shadow-lg",
          "p-2",
        ].join(" ")}
        role="menu"
      >
        {token ? (
          <>
            <Link
              href="/profile"
              className={itemClass}
              onClick={closeMenu}
              role="menuitem"
            >
              Profile
            </Link>
            <Link
              href="/settings"
              className={itemClass}
              onClick={closeMenu}
              role="menuitem"
            >
              Settings
            </Link>
            <Link
              href="/studio"
              className={itemClass}
              onClick={closeMenu}
              role="menuitem"
            >
              Studio
            </Link>
            <Link
              href="/library"
              className={itemClass}
              onClick={closeMenu}
              role="menuitem"
            >
              Library
            </Link>
            <Link
              href="/history"
              className={itemClass}
              onClick={closeMenu}
              role="menuitem"
            >
              History
            </Link>
            <Link
              href="/notifications"
              className={itemClass}
              onClick={closeMenu}
              role="menuitem"
            >
              Notifications
            </Link>
            <Link
              href="/subscriptions"
              className={itemClass}
              onClick={closeMenu}
              role="menuitem"
            >
              Subscriptions
            </Link>
            {isAdmin ? (
              <Link
                href="/admin"
                className={itemClass}
                onClick={closeMenu}
                role="menuitem"
              >
                Admin
              </Link>
            ) : null}
            <div className="my-2 h-px bg-border" />
            <button
              type="button"
              className={itemClass}
              onClick={onLogout}
              role="menuitem"
            >
              Log out
            </button>
          </>
        ) : (
          <>
            <Link
              href={loginHref}
              className={itemClass}
              onClick={closeMenu}
              role="menuitem"
            >
              Log in
            </Link>
            <Link
              href={registerHref}
              className={itemClass}
              onClick={closeMenu}
              role="menuitem"
            >
              Register
            </Link>
          </>
        )}
      </div>
    </details>
  );
}
