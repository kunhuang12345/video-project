"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import AuthNav from "./AuthNav";
import ThemeToggle from "./ThemeToggle";

const NAV_ITEMS = [
  { href: "/", label: "Browse" },
  { href: "/groups", label: "My groups" },
];

function isActivePath(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname.startsWith(href);
}

export default function TopNav() {
  const pathname = usePathname() || "/";

  return (
    <nav className="flex flex-wrap items-center gap-2 text-sm">
      {NAV_ITEMS.map((item) => {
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
