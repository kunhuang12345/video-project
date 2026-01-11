"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { getStoredAuthToken } from "@/lib/uploadAuth";

type NavItem = {
  key: string;
  label: string;
  href: string;
  requiresAuth?: boolean;
  active?: (pathname: string, searchParams: URLSearchParams) => boolean;
};

function HomeIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V10.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CollectionIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M4 6h16M4 12h16M4 18h16"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CompassIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 22a10 10 0 1 0-10-10 10 10 0 0 0 10 10Z"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M14.5 9.5 10 11l-1.5 4.5L13 13l1.5-3.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function UsersIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M4 21a8 8 0 0 1 16 0"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SearchIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M11 19a8 8 0 1 0-8-8 8 8 0 0 0 8 8Z"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="m21 21-4.35-4.35"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function BellIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 7h18s-3 0-3-7Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M13.7 21a2 2 0 0 1-3.4 0"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function LibraryIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M4 4h12a2 2 0 0 1 2 2v14H6a2 2 0 0 0-2 2V4Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M6 20h14V6a2 2 0 0 0-2-2h-2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function QueueIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M7 7h14M7 12h14M7 17h14"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M3.5 7h.01M3.5 12h.01M3.5 17h.01"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

function HistoryIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 8v4l3 2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M21 12a9 9 0 1 1-3.2-6.9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M21 4v6h-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TagIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M20.5 13.5 13.5 20.5a2 2 0 0 1-2.8 0l-7.2-7.2V3.5h9.8l7.2 7.2a2 2 0 0 1 0 2.8Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M7.5 7.5h.01"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ClockIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 22a10 10 0 1 0-10-10 10 10 0 0 0 10 10Z"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M12 6v6l4 2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PlayCircleIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 22a10 10 0 1 0-10-10 10 10 0 0 0 10 10Z"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M10 8.5v7l6-3.5-6-3.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HeartIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 21s-7-4.6-9.2-9.2A5.5 5.5 0 0 1 12 5.7a5.5 5.5 0 0 1 9.2 6.1C19 16.4 12 21 12 21Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function SidebarNav({
  onNavigate,
}: {
  onNavigate?: (() => void) | undefined;
}) {
  const pathname = usePathname() || "/";
  const sp = useSearchParams();

  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    queueMicrotask(() => {
      setToken(getStoredAuthToken());
    });
  }, [pathname]);

  const searchParams = useMemo(() => new URLSearchParams(sp?.toString()), [sp]);

  const items: Array<NavItem & { icon: React.ReactNode }> = useMemo(
    () => [
      {
        key: "home",
        label: "Browse videos",
        href: "/",
        icon: <HomeIcon className="size-5" />,
        active: (p, s) => p === "/" && (s.get("view") ?? "videos") !== "groups",
      },
      {
        key: "search",
        label: "Search",
        href: "/search",
        icon: <SearchIcon className="size-5" />,
        active: (p) => p === "/search" || p.startsWith("/search/"),
      },
      {
        key: "explore",
        label: "Explore",
        href: "/explore",
        icon: <CompassIcon className="size-5" />,
        active: (p) => p === "/explore" || p.startsWith("/explore/"),
      },
      {
        key: "browse-groups",
        label: "Browse groups",
        href: "/?view=groups",
        icon: <CollectionIcon className="size-5" />,
        active: (p, s) => p === "/" && (s.get("view") ?? "videos") === "groups",
      },
      {
        key: "playlists",
        label: "Playlists",
        href: "/playlists",
        icon: <CollectionIcon className="size-5" />,
        active: (p) => p === "/playlists" || p.startsWith("/playlists/"),
      },
      {
        key: "tags",
        label: "Tags",
        href: "/tags",
        icon: <TagIcon className="size-5" />,
        active: (p) =>
          p === "/tags" || (p.startsWith("/tags/") && !p.startsWith("/tags/following")),
      },
      {
        key: "followed-tags-feed",
        label: "Followed tags",
        href: "/tags/following/feed",
        requiresAuth: true,
        icon: <TagIcon className="size-5" />,
        active: (p) => p === "/tags/following/feed" || p.startsWith("/tags/following/feed/"),
      },
      {
        key: "tag-bundles",
        label: "Tag bundles",
        href: "/tag-bundles",
        icon: <TagIcon className="size-5" />,
        active: (p) => p === "/tag-bundles",
      },
      {
        key: "creators",
        label: "Creators",
        href: "/creators",
        icon: <UsersIcon className="size-5" />,
        active: (p) => p === "/creators" || p.startsWith("/creators/"),
      },
      {
        key: "subscriptions",
        label: "Subscriptions",
        href: "/subscriptions",
        requiresAuth: true,
        icon: <CollectionIcon className="size-5" />,
        active: (p) => p === "/subscriptions" || p.startsWith("/subscriptions/"),
      },
      {
        key: "notifications",
        label: "Notifications",
        href: "/notifications",
        requiresAuth: true,
        icon: <BellIcon className="size-5" />,
        active: (p) => p === "/notifications" || p.startsWith("/notifications/"),
      },
      {
        key: "my-groups",
        label: "My groups",
        href: "/groups",
        requiresAuth: true,
        icon: <UsersIcon className="size-5" />,
        active: (p) => p === "/groups" || p.startsWith("/groups/"),
      },
      {
        key: "library",
        label: "Library",
        href: "/library",
        requiresAuth: true,
        icon: <LibraryIcon className="size-5" />,
        active: (p) => p === "/library" || p.startsWith("/library/"),
      },
      {
        key: "continue-watching",
        label: "Continue watching",
        href: "/continue-watching",
        requiresAuth: true,
        icon: <PlayCircleIcon className="size-5" />,
        active: (p) => p === "/continue-watching" || p.startsWith("/continue-watching/"),
      },
      {
        key: "watch-later",
        label: "Watch later",
        href: "/watch-later",
        requiresAuth: true,
        icon: <ClockIcon className="size-5" />,
        active: (p) => p === "/watch-later" || p.startsWith("/watch-later/"),
      },
      {
        key: "liked",
        label: "Liked",
        href: "/liked",
        requiresAuth: true,
        icon: <HeartIcon className="size-5" />,
        active: (p) => p === "/liked" || p.startsWith("/liked/"),
      },
      {
        key: "history",
        label: "History",
        href: "/history",
        requiresAuth: true,
        icon: <HistoryIcon className="size-5" />,
        active: (p) => p === "/history" || p.startsWith("/history/"),
      },
      {
        key: "queue",
        label: "Queue",
        href: "/queue",
        icon: <QueueIcon className="size-5" />,
        active: (p) => p === "/queue" || p.startsWith("/queue/"),
      },
    ],
    [],
  );

  return (
    <nav className="flex flex-col gap-1 p-3 text-sm">
      {items.map((item) => {
        const active = item.active
          ? item.active(pathname, searchParams)
          : pathname === item.href || pathname.startsWith(item.href);

        const href =
          item.requiresAuth && !token
            ? `/login?next=${encodeURIComponent(item.href)}`
            : item.href;

        return (
          <Link
            key={item.key}
            href={href}
            onClick={onNavigate}
            className={[
              "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-surface-2 text-foreground shadow-sm"
                : "text-muted-foreground hover:bg-surface hover:text-foreground",
            ].join(" ")}
            aria-current={active ? "page" : undefined}
          >
            <span className="text-muted-foreground">{item.icon}</span>
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
