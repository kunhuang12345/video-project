"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { apiPath } from "@/lib/apiBasePath";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";

export default function LogoutButton() {
  const router = useRouter();

  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    queueMicrotask(() => {
      setToken(getStoredAuthToken());
    });
  }, []);

  const onLogout = useCallback(async () => {
    const current = token ?? getStoredAuthToken();
    clearStoredAuthToken();
    setToken(null);
    router.replace("/");
    router.refresh();

    if (!current) return;
    try {
      await fetch(apiPath("/v1/auth/logout"), {
        method: "POST",
        headers: { accept: "application/json", Authorization: bearerToken(current) },
      });
    } catch {
      // ignore
    }
  }, [router, token]);

  if (!token) return null;

  return (
    <button
      type="button"
      onClick={() => void onLogout()}
      className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      Log out
    </button>
  );
}

