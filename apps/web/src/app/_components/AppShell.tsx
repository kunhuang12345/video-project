"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useMemo } from "react";

import AdminShell from "./AdminShell";
import Shell from "./Shell";
import { ToastProvider } from "./ui/toast";

const LAST_NON_ADMIN_PATH_KEY = "vedio.lastNonAdminPath";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";

  const isAdmin = useMemo(() => pathname === "/admin" || pathname.startsWith("/admin/"), [
    pathname,
  ]);
  const isEmbed = useMemo(() => pathname === "/embed" || pathname.startsWith("/embed/"), [
    pathname,
  ]);

  useEffect(() => {
    if (isAdmin) return;
    try {
      const next = `${window.location.pathname}${window.location.search}`;
      sessionStorage.setItem(LAST_NON_ADMIN_PATH_KEY, next);
    } catch {
      // ignore
    }
  }, [isAdmin, pathname]);

  if (isAdmin) {
    return (
      <ToastProvider>
        <Suspense fallback={<div className="min-h-screen bg-background" />}>
          <AdminShell lastNonAdminPathKey={LAST_NON_ADMIN_PATH_KEY}>
            {children}
          </AdminShell>
        </Suspense>
      </ToastProvider>
    );
  }

  if (isEmbed) {
    return <ToastProvider>{children}</ToastProvider>;
  }

  return (
    <ToastProvider>
      <Shell>{children}</Shell>
    </ToastProvider>
  );
}
