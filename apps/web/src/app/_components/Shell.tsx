"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";

import HeaderSearch from "./HeaderSearch";
import SidebarNav from "./SidebarNav";
import AccountMenu from "./AccountMenu";
import ThemeToggle from "./ThemeToggle";
import { GlobalMiniPlayerProvider } from "./GlobalMiniPlayer";
import { apiPath } from "@/lib/apiBasePath";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import { recordWatchHistory } from "@/lib/history";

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

function MenuIcon(props: React.SVGProps<SVGSVGElement>) {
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

function UploadIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 3v12m0-12 4 4m-4-4-4 4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5 21h14a2 2 0 0 0 2-2v-4H3v4a2 2 0 0 0 2 2Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function VedioMark(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M6.5 5.5v13l12-6.5-12-6.5Z"
        fill="currentColor"
      />
      <path
        d="M4.75 4.75h14.5v14.5H4.75V4.75Z"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [nextPath, setNextPath] = useState(pathname);

  useEffect(() => {
    queueMicrotask(() => {
      setToken(getStoredAuthToken());
    });
  }, [pathname]);

  useEffect(() => {
    queueMicrotask(() => {
      setMobileNavOpen(false);
    });
  }, [pathname]);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        setNextPath(`${window.location.pathname}${window.location.search}`);
      } catch {
        setNextPath(pathname);
      }
    });
  }, [pathname]);

  useEffect(() => {
    const parts = pathname.split("/").filter(Boolean);
    if (parts[0] !== "watch" || !parts[1]) return;

    let videoId = parts[1];
    try {
      videoId = decodeURIComponent(parts[1]);
      recordWatchHistory(videoId);
    } catch {
      recordWatchHistory(videoId);
    }

    const stored = getStoredAuthToken();
    if (!stored) return;

    fetch(apiPath(`/v1/me/history/${encodeURIComponent(videoId)}`), {
      method: "PUT",
      headers: {
        accept: "application/json",
        Authorization: bearerToken(stored),
        "content-type": "application/json",
      },
      body: JSON.stringify({ watchedAt: new Date().toISOString() }),
    })
      .then((res) => {
        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
        }
      })
      .catch(() => {
        // ignore
      });
  }, [pathname]);

  const uploadHref = token ? "/upload" : `/login?next=${encodeURIComponent("/upload")}`;

  const onCloseMobileNav = useCallback(() => setMobileNavOpen(false), []);

  return (
    <GlobalMiniPlayerProvider>
    <div className="min-h-screen bg-gradient-to-b from-background via-background to-surface-2">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-3 px-4">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className={[
              "inline-flex size-10 items-center justify-center rounded-xl border border-border bg-surface text-foreground transition md:hidden",
              "hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            ].join(" ")}
            aria-label="Open menu"
          >
            <MenuIcon className="size-5" />
          </button>

          <Link href="/" className="flex items-center gap-2">
            <div className="grid size-9 place-items-center rounded-xl bg-accent text-accent-foreground shadow-sm">
              <VedioMark className="size-5" />
            </div>
            <div className="hidden leading-tight sm:block">
              <div className="text-sm font-semibold tracking-tight">ReelNook</div>
            </div>
          </Link>

          <div className="mx-auto w-full max-w-2xl flex-1">
            <Suspense
              fallback={
                <div className="h-10 w-full animate-pulse rounded-xl border border-border bg-surface-2" />
              }
            >
              <HeaderSearch />
            </Suspense>
          </div>

          <div className="flex items-center gap-2">
            <IconButton href={uploadHref} title="Upload">
              <UploadIcon className="size-5" />
            </IconButton>
            <AccountMenu nextPath={nextPath} />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-[1600px]">
        <aside className="hidden w-60 shrink-0 border-r border-border bg-surface/40 md:block">
          <Suspense
            fallback={
              <div className="p-3">
                <div className="h-40 animate-pulse rounded-xl border border-border bg-surface" />
              </div>
            }
          >
            <SidebarNav />
          </Suspense>
        </aside>

        <main className="min-w-0 flex-1 px-4 py-6 md:px-6">{children}</main>
      </div>

      {mobileNavOpen ? (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          role="presentation"
          onClick={onCloseMobileNav}
        >
          <div
            className="h-full w-72 bg-background shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-4">
              <div className="text-sm font-semibold">Menu</div>
              <button
                type="button"
                onClick={onCloseMobileNav}
                className={[
                  "rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition",
                  "hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                ].join(" ")}
              >
                Close
              </button>
            </div>
            <div className="p-2">
              <Suspense
                fallback={
                  <div className="p-3">
                    <div className="h-40 animate-pulse rounded-xl border border-border bg-surface" />
                  </div>
                }
              >
                <SidebarNav onNavigate={onCloseMobileNav} />
              </Suspense>
            </div>
          </div>
        </div>
      ) : null}

      <footer className="border-t border-border py-10">
        <div className="mx-auto max-w-[1600px] px-4 text-xs text-muted-foreground">
          Local-only MVP stack: Next.js + Fastify + Postgres + MinIO.
        </div>
      </footer>
    </div>
    </GlobalMiniPlayerProvider>
  );
}
