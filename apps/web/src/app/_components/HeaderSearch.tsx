"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const RECENT_SEARCHES_KEY = "vedio.recentSearches";
const RECENT_SEARCHES_MAX = 8;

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

  const [draft, setDraft] = useState(q);
  const [recent, setRecent] = useState<string[]>([]);
  const [open, setOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if (el.value !== q) el.value = q;
    queueMicrotask(() => setDraft(q));
  }, [q]);

  const persistRecent = useCallback((value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;

    const next = [
      trimmed,
      ...recent.filter((it) => it.toLowerCase() !== trimmed.toLowerCase()),
    ].slice(0, RECENT_SEARCHES_MAX);

    setRecent(next);
    try {
      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, [recent]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      if (!Array.isArray(parsed)) return;

      const items = parsed
        .filter((it): it is string => typeof it === "string" && Boolean(it.trim()))
        .slice(0, RECENT_SEARCHES_MAX);
      queueMicrotask(() => setRecent(items));
    } catch {
      // ignore
    }
  }, []);

  const applyQuery = useCallback((value: string) => {
    const trimmed = value.trim();
    if (trimmed) persistRecent(trimmed);

    setOpen(false);
    router.push(
      `/${buildQueryString({
        q: trimmed ? trimmed : null,
        view: view !== "videos" ? view : null,
      })}`,
    );
  }, [persistRecent, router, view]);

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const value = inputRef.current?.value ?? "";
      applyQuery(value);
    },
    [applyQuery],
  );

  const placeholder = useMemo(() => {
    if (pathname === "/") return view === "groups" ? "Search groups…" : "Search videos…";
    return "Search videos…";
  }, [pathname, view]);

  const suggestions = useMemo(() => {
    if (recent.length === 0) return [];
    const needle = draft.trim().toLowerCase();
    if (!needle) return recent;
    return recent.filter((it) => it.toLowerCase().includes(needle));
  }, [draft, recent]);

  const onClearRecent = useCallback(() => {
    setRecent([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // ignore
    }
  }, []);

  return (
    <form onSubmit={onSubmit} className="flex w-full items-center gap-2">
      <div
        ref={containerRef}
        className="relative w-full"
        onFocusCapture={() => setOpen(true)}
        onBlurCapture={(e) => {
          const next = e.relatedTarget as Node | null;
          if (next && containerRef.current?.contains(next)) return;
          setOpen(false);
        }}
      >
        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-muted-foreground">
          <SearchIcon className="size-4" />
        </div>
        <input
          ref={inputRef}
          defaultValue={q}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          className={[
            "w-full rounded-xl border border-border bg-surface-2 py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/70",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          ].join(" ")}
        />

        {open && suggestions.length > 0 ? (
          <div
            className={[
              "absolute left-0 right-0 top-[calc(100%+0.5rem)] z-30 overflow-hidden rounded-2xl border border-border bg-surface shadow-lg",
              "p-2",
            ].join(" ")}
          >
            <div className="flex items-center justify-between px-1 pb-2 text-xs text-muted-foreground">
              <span>Recent searches</span>
              <button
                type="button"
                className="rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onClearRecent}
              >
                Clear
              </button>
            </div>
            <div className="max-h-64 overflow-auto">
              {suggestions.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    inputRef.current?.focus();
                    if (inputRef.current) inputRef.current.value = value;
                    setDraft(value);
                    applyQuery(value);
                  }}
                >
                  <span className="truncate">{value}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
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
