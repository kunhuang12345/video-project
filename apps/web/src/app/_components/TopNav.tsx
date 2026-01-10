"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import AuthNav from "./AuthNav";
import ThemeToggle from "./ThemeToggle";
import { apiPath } from "@/lib/apiBasePath";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";

const NAV_ITEMS = [
  { href: "/", label: "Browse" },
  { href: "/creators", label: "Creators" },
  { href: "/subscriptions", label: "Subscriptions" },
  { href: "/groups", label: "My groups" },
  { href: "/library", label: "Library" },
];

function isActivePath(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname.startsWith(href);
}

export default function TopNav() {
  const pathname = usePathname() || "/";

  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const token = getStoredAuthToken();
    if (!token) {
      queueMicrotask(() => {
        setIsAdmin(false);
      });
      return;
    }

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath("/v1/auth/me"), {
          signal: ac.signal,
          headers: {
            accept: "application/json",
            Authorization: bearerToken(token),
          },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setIsAdmin(false);
          return;
        }

        if (!res.ok) {
          setIsAdmin(false);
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
        setIsAdmin(Boolean(admin));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setIsAdmin(false);
        }
      }
    })();

    return () => ac.abort();
  }, [pathname]);

  const extraItems = useMemo(() => {
    if (!isAdmin) return [];
    return [{ href: "/admin", label: "Admin" }];
  }, [isAdmin]);

  return (
    <nav className="flex flex-wrap items-center gap-2 text-sm">
      {[...NAV_ITEMS, ...extraItems].map((item) => {
        const active = isActivePath(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={[
              "rounded-lg px-3 py-2 text-sm font-medium transition",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-surface-2 text-foreground shadow-sm"
                : "text-muted-foreground hover:bg-surface hover:text-foreground",
            ].join(" ")}
            aria-current={active ? "page" : undefined}
          >
            {item.label}
          </Link>
        );
      })}

      <AuthNav />
      <ThemeToggle />
      <Link
        href="/upload"
        className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Upload
      </Link>
    </nav>
  );
}
