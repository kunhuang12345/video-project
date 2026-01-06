"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo } from "react";

import AdminShell from "./AdminShell";
import Shell from "./Shell";

const LAST_NON_ADMIN_PATH_KEY = "vedio.lastNonAdminPath";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";

  const isAdmin = useMemo(() => pathname === "/admin" || pathname.startsWith("/admin/"), [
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
      <AdminShell lastNonAdminPathKey={LAST_NON_ADMIN_PATH_KEY}>{children}</AdminShell>
    );
  }

  return <Shell>{children}</Shell>;
}

