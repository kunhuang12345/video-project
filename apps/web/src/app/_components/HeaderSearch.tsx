"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useRef } from "react";

function buildQueryString(params: Record<string, string | null | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (!v) continue;
    sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

function SearchIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16Z"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M21 21l-4.3-4.3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function HeaderSearch() {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();

  const q = (searchParams.get("q") ?? "").trim();
  const viewRaw = (searchParams.get("view") ?? "").toLowerCase();
  const view = viewRaw === "groups" ? "groups" : "videos";

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if (el.value !== q) el.value = q;
  }, [q]);

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const value = inputRef.current?.value ?? "";
      router.push(
        `/${buildQueryString({
          q: value.trim() ? value.trim() : null,
          view: view !== "videos" ? view : null,
        })}`,
      );
    },
    [router, view],
  );

  const placeholder = useMemo(() => {
    if (pathname === "/") return view === "groups" ? "Search groups…" : "Search videos…";
    return "Search videos…";
  }, [pathname, view]);

  return (
    <form onSubmit={onSubmit} className="flex w-full items-center gap-2">
      <div className="relative w-full">
        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-muted-foreground">
          <SearchIcon className="size-4" />
        </div>
        <input
          ref={inputRef}
          defaultValue={q}
          placeholder={placeholder}
          className={[
            "w-full rounded-xl border border-border bg-surface-2 py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/70",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          ].join(" ")}
        />
      </div>
      <button
        type="submit"
        aria-label="Search"
        className={[
          "inline-flex shrink-0 items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition",
          "hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        ].join(" ")}
      >
        <span className="hidden sm:inline">Search</span>
        <span className="sm:hidden" aria-hidden="true">
          <SearchIcon className="size-4" />
        </span>
      </button>
    </form>
  );
}
