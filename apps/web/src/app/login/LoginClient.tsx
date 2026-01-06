"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import { apiPath } from "@/lib/apiBasePath";
import {
  AUTH_TOKEN_STORAGE_KEY,
  bearerToken,
  clearStoredAuthToken,
  storeAuthToken,
} from "@/lib/uploadAuth";

function safeNextPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "/profile";
  if (!trimmed.startsWith("/")) return "/profile";
  if (trimmed.startsWith("//")) return "/profile";
  return trimmed;
}

const DEMO_EMAIL = "demo@vedio.local";
const DEMO_PASSWORD = "demo_password";

export default function LoginClient({ nextPath }: { nextPath: string }) {
  const router = useRouter();

  const safeNext = useMemo(() => safeNextPath(nextPath), [nextPath]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [storedToken, setStoredToken] = useState<string | null>(null);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const storedLocal = localStorage
          .getItem(AUTH_TOKEN_STORAGE_KEY)
          ?.trim();
        if (storedLocal) {
          setStoredToken(storedLocal);
          return;
        }
      } catch {
        // ignore
      }

      try {
        const storedSession = sessionStorage
          .getItem(AUTH_TOKEN_STORAGE_KEY)
          ?.trim();
        if (storedSession) {
          setStoredToken(storedSession);
        }
      } catch {
        // ignore
      }
    });
  }, []);

  const onLogout = useCallback(() => {
    const token = storedToken;

    clearStoredAuthToken();
    setEmail("");
    setPassword("");
    setRemember(false);
    setStoredToken(null);
    setError(null);
    setNotice(null);
    router.replace("/");
    router.refresh();

    if (!token) return;
    fetch(apiPath("/v1/auth/logout"), {
      method: "POST",
      headers: { accept: "application/json", Authorization: bearerToken(token) },
    }).catch(() => {
      // ignore
    });
  }, [router, storedToken]);

  const onSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (busy) return;

      const normalizedEmail = email.trim();
      const normalizedPassword = password;

      setBusy(true);
      setError(null);
      setNotice(null);

      try {
        if (!normalizedEmail || !normalizedPassword) {
          setError("Enter your email and password.");
          return;
        }

        const res = await fetch(apiPath("/v1/auth/login"), {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({
            email: normalizedEmail,
            password: normalizedPassword,
          }),
        });

        if (res.status === 401) {
          setError("Login failed. Check your credentials and try again.");
          return;
        }
        if (res.status === 404) {
          setError("Login is not available yet. Update the API and retry.");
          return;
        }
        if (!res.ok) {
          setError("Login failed. Please try again.");
          return;
        }

        const data = (await res.json()) as unknown;
        const token =
          data && typeof data === "object" && "token" in data
            ? String((data as { token?: unknown }).token ?? "")
            : "";
        if (!token.trim()) {
          setError("Login failed. Please try again.");
          return;
        }

        storeAuthToken(token, remember);
        router.replace(safeNext);
        router.refresh();
      } finally {
        setBusy(false);
      }
    },
    [busy, email, password, remember, router, safeNext],
  );

  const onUseDemo = useCallback(() => {
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    setNotice("Filled demo credentials (local dev).");
    setError(null);
  }, []);

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Log in</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Invite-only access. Have an invite?{" "}
          <Link href="/register" className="text-foreground underline underline-offset-4 hover:opacity-90">
            Create an account
          </Link>
          .
        </p>
      </div>

      {storedToken ? (
        <div className="rounded-2xl border border-border bg-surface p-5 text-sm">
          <div className="font-medium">You’re already logged in</div>
          <div className="mt-1 text-muted-foreground">
            Continue to upload, or log out to switch credentials.
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => router.replace(safeNext)}
              className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Continue
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Log out
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-foreground">
          {error}
        </div>
      ) : null}

      {notice ? (
        <div className="rounded-2xl border border-border bg-surface p-4 text-sm text-foreground">
          {notice}
        </div>
      ) : null}

      <form
        onSubmit={onSubmit}
        className="rounded-2xl border border-border bg-surface p-5"
      >
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              Local demo: <span className="text-foreground">{DEMO_EMAIL}</span>
            </div>
            <button
              type="button"
              onClick={onUseDemo}
              disabled={busy}
              className="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              Use demo account
            </button>
          </div>

          <label className="grid gap-2">
            <span className="text-sm font-medium">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              autoComplete="username"
              disabled={busy}
            />
          </label>

          <label className="grid gap-2">
            <span className="text-sm font-medium">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Invite-only"
              className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              autoComplete="current-password"
              disabled={busy}
            />
          </label>

          <label className="flex items-start gap-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="mt-1 size-4 rounded border border-border bg-surface-2"
              disabled={busy}
            />
            <span>
              Remember on this device{" "}
              <span className="block text-xs text-muted-foreground">
                If unchecked, your session is stored only for this tab.
              </span>
            </span>
          </label>

          <button
            type="submit"
            disabled={busy}
            className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {busy ? "Logging in…" : "Log in"}
          </button>
        </div>
      </form>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <Link href="/" className="transition hover:text-foreground">
          Back to Browse
        </Link>
        <span>
          Next: <span className="text-foreground">{safeNext}</span>
        </span>
      </div>
    </div>
  );
}
