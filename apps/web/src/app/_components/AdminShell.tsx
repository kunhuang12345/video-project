"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import ThemeToggle from "./ThemeToggle";
import { getStoredAuthToken } from "@/lib/uploadAuth";

function ShieldIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 2 20 6v7c0 5-3.5 8.5-8 9-4.5-.5-8-4-8-9V6l8-4Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ExitIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M10 17H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M15 7l5 5-5 5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M20 12H10"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconButton({
  href,
  title,
  children,
}: {
  href: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      title={title}
      aria-label={title}
      className={[
        "inline-flex size-10 items-center justify-center rounded-xl border border-border bg-surface text-foreground transition",
        "hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      ].join(" ")}
    >
      {children}
    </Link>
  );
}

export default function AdminShell({
  children,
  lastNonAdminPathKey,
}: {
  children: React.ReactNode;
  lastNonAdminPathKey: string;
}) {
  const pathname = usePathname() || "/admin";
  const searchParams = useSearchParams();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    queueMicrotask(() => setToken(getStoredAuthToken()));
  }, [pathname]);

  const mode = useMemo(() => {
    const raw = (searchParams.get("mode") ?? "").toLowerCase();
    return raw === "groups" ? "groups" : "videos";
  }, [searchParams]);

  const accountHref = token ? "/profile" : "/login?next=%2Fprofile";

  const exitHref = useMemo(() => {
    try {
      const fromStorage = sessionStorage.getItem(lastNonAdminPathKey);
      if (fromStorage && !fromStorage.startsWith("/admin")) return fromStorage;
    } catch {
      // ignore
    }
    return "/";
  }, [lastNonAdminPathKey]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-background via-surface/40 to-surface-2">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/70 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4">
          <Link href="/admin" className="flex items-center gap-2">
            <div className="grid size-9 place-items-center rounded-xl bg-surface-2 text-foreground shadow-sm">
              <ShieldIcon className="size-5" />
            </div>
            <div className="hidden leading-tight sm:block">
              <div className="text-sm font-semibold tracking-tight">Admin</div>
              <div className="text-xs text-muted-foreground">Manage videos and groups</div>
            </div>
          </Link>

          <div className="ml-auto flex items-center gap-2">
            <Link
              href={exitHref}
              className={[
                "inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition",
                "hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              ].join(" ")}
              title="Exit admin"
            >
              <ExitIcon className="size-4" />
              <span className="hidden sm:inline">Exit admin</span>
            </Link>
            <IconButton href={accountHref} title="Account">
              <span className="text-sm font-semibold">Me</span>
            </IconButton>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-[1440px]">
        <aside className="hidden w-72 shrink-0 border-r border-border bg-surface/30 md:block">
          <nav className="p-3 text-sm">
            {[
              {
                href: "/admin",
                label: "Videos",
                active: pathname === "/admin" && mode === "videos",
              },
              { href: "/admin?mode=groups", label: "Groups", active: pathname === "/admin" && mode === "groups" },
              { href: "/admin/featured", label: "Featured", active: pathname.startsWith("/admin/featured") },
              { href: "/admin/tag-bundles", label: "Tag bundles", active: pathname.startsWith("/admin/tag-bundles") },
              {
                href: "/admin/publish-requests",
                label: "Publish requests",
                active: pathname.startsWith("/admin/publish-requests"),
              },
              { href: "/admin/audit-log", label: "Audit log", active: pathname.startsWith("/admin/audit-log") },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={[
                  "flex items-center justify-between rounded-xl px-3 py-2 font-medium transition",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  item.active
                    ? "bg-surface-2 text-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-surface hover:text-foreground",
                ].join(" ")}
              >
                {item.label}
              </Link>
            ))}

            <div className="mt-4 rounded-xl border border-border bg-surface p-3 text-xs text-muted-foreground">
              Admin is a separate mode. Exit to return to normal browsing.
            </div>
          </nav>
        </aside>

        <main className="min-w-0 flex-1 px-4 py-6 md:px-6">{children}</main>
      </div>
    </div>
  );
}
