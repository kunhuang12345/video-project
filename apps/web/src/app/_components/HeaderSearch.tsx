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

import { extractTagFromSearchQuery, normalizeTag } from "@/lib/p5Discoverability";
import { apiPath } from "@/lib/apiBasePath";

const RECENT_SEARCHES_KEY = "vedio.recentSearches";
const RECENT_SEARCHES_MAX = 8;
const SUGGESTION_LIMIT = 5;
const SUGGEST_DEBOUNCE_MS = 180;

function isEditableElement(target: EventTarget | null): boolean {
  if (!target) return false;
  if (!(target instanceof HTMLElement)) return false;

  const tag = target.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  return target.isContentEditable;
}

function isModalOpen(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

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

type SuggestTag = { tag: string; publishedVideoCount: number };
type SuggestChannel = { userId: string; displayName: string; avatarUrl?: string | null };
type SuggestVideo = { videoId: string; title: string; thumbnailUrl?: string | null };
type SuggestResponse = {
  tags?: unknown;
  channels?: unknown;
  videos?: unknown;
};

type SuggestData = {
  tags: SuggestTag[];
  channels: SuggestChannel[];
  videos: SuggestVideo[];
};

function normalizeSuggestData(data: unknown): SuggestData {
  const raw = (data && typeof data === "object" ? (data as SuggestResponse) : null) ?? {};

  const tags = Array.isArray(raw.tags) ? raw.tags : [];
  const channels = Array.isArray(raw.channels) ? raw.channels : [];
  const videos = Array.isArray(raw.videos) ? raw.videos : [];

  return {
    tags: tags.flatMap((it): SuggestTag[] => {
      if (!it || typeof it !== "object") return [];
      const obj = it as Record<string, unknown>;
      const tag = typeof obj.tag === "string" ? obj.tag.trim() : "";
      if (!tag) return [];
      const n = typeof obj.publishedVideoCount === "number"
        ? obj.publishedVideoCount
        : Number(obj.publishedVideoCount);
      if (!Number.isFinite(n) || n < 0) return [];
      return [{ tag, publishedVideoCount: Math.floor(n) }];
    }),
    channels: channels.flatMap((it): SuggestChannel[] => {
      if (!it || typeof it !== "object") return [];
      const obj = it as Record<string, unknown>;
      const userId = typeof obj.userId === "string" ? obj.userId.trim() : "";
      if (!userId) return [];
      const displayName = typeof obj.displayName === "string" ? obj.displayName.trim() : "";
      const avatarUrl = typeof obj.avatarUrl === "string" ? obj.avatarUrl : null;
      return [{ userId, displayName: displayName || userId, avatarUrl }];
    }),
    videos: videos.flatMap((it): SuggestVideo[] => {
      if (!it || typeof it !== "object") return [];
      const obj = it as Record<string, unknown>;
      const videoId = typeof obj.videoId === "string" ? obj.videoId.trim() : "";
      if (!videoId) return [];
      const title = typeof obj.title === "string" ? obj.title.trim() : "";
      const thumbnailUrl = typeof obj.thumbnailUrl === "string" ? obj.thumbnailUrl : null;
      return [{ videoId, title: title || videoId, thumbnailUrl }];
    }),
  };
}

export default function HeaderSearch() {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();

  const q = (searchParams.get("q") ?? "").trim();
  const viewRaw = (searchParams.get("view") ?? "").toLowerCase();
  const view = viewRaw === "groups" ? "groups" : "videos";

  const [draft, setDraft] = useState(q);
  const [filterDraft, setFilterDraft] = useState(q);
  const [recent, setRecent] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const [suggest, setSuggest] = useState<SuggestData>({ tags: [], channels: [], videos: [] });
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [suggestSupported, setSuggestSupported] = useState(true);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraft(q);
    setFilterDraft(q);
  }, [q]);

  useEffect(() => {
    if (!open) setActiveIndex(-1);
  }, [open]);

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

  useEffect(() => {
    if (!open) return;
    if (!suggestSupported) return;

    const needle = filterDraft.trim();
    if (!needle) {
      setSuggest({ tags: [], channels: [], videos: [] });
      setSuggestLoading(false);
      setSuggestError(null);
      return;
    }

    const ac = new AbortController();
    const timeout = window.setTimeout(() => {
      (async () => {
        try {
          setSuggestLoading(true);
          setSuggestError(null);

          const res = await fetch(
            apiPath(`/v1/search/suggest?q=${encodeURIComponent(needle)}`),
            { signal: ac.signal, headers: { accept: "application/json" } },
          );

          if (res.status === 404) {
            setSuggestSupported(false);
            setSuggest({ tags: [], channels: [], videos: [] });
            setSuggestError(null);
            return;
          }

          if (res.status === 400) {
            setSuggest({ tags: [], channels: [], videos: [] });
            setSuggestError(null);
            return;
          }

          if (!res.ok) throw new Error(`Suggest failed: ${res.status}`);

          const data = normalizeSuggestData((await res.json()) as unknown);
          setSuggest({
            tags: data.tags.slice(0, SUGGESTION_LIMIT),
            channels: data.channels.slice(0, SUGGESTION_LIMIT),
            videos: data.videos.slice(0, SUGGESTION_LIMIT),
          });
        } catch (e) {
          if ((e as Error).name === "AbortError") return;
          setSuggest({ tags: [], channels: [], videos: [] });
          setSuggestError((e as Error).message || "Suggest failed");
        } finally {
          setSuggestLoading(false);
        }
      })().catch(() => {
        setSuggestLoading(false);
      });
    }, SUGGEST_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeout);
      ac.abort();
    };
  }, [filterDraft, open, suggestSupported]);

  const applyQuery = useCallback(
    (value: string) => {
      const trimmed = value.trim();
      if (trimmed) persistRecent(trimmed);

      setDraft(trimmed);
      setFilterDraft(trimmed);
      setOpen(false);
      setActiveIndex(-1);

      const rawTag = extractTagFromSearchQuery(trimmed);
      const tag = rawTag ? normalizeTag(rawTag) : null;
      if (tag) {
        router.push(`/tags/${encodeURIComponent(tag)}`);
        return;
      }

      router.push(
        `/${buildQueryString({
          q: trimmed ? trimmed : null,
          view: view !== "videos" ? view : null,
        })}`,
      );
    },
    [persistRecent, router, view],
  );

  const applyNavigation = useCallback(
    (href: string) => {
      setOpen(false);
      setActiveIndex(-1);
      setDraft(filterDraft.trim());
      router.push(href);
    },
    [filterDraft, router],
  );

  const onSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      applyQuery(draft);
    },
    [applyQuery, draft],
  );

  const placeholder = useMemo(() => {
    void pathname;
    return view === "groups" ? "Search groups…" : "Search videos…";
  }, [pathname, view]);

  const tagSuggestion = useMemo(() => {
    const rawTag = extractTagFromSearchQuery(filterDraft.trim());
    if (!rawTag) return null;
    return normalizeTag(rawTag);
  }, [filterDraft]);

  const recentSuggestions = useMemo(() => {
    if (recent.length === 0) return [];
    const needle = filterDraft.trim().toLowerCase();
    if (!needle) return recent;
    return recent.filter((it) => it.toLowerCase().includes(needle));
  }, [filterDraft, recent]);

  const menuItems = useMemo(() => {
    const out: Array<
      | { type: "tag"; tag: string; label: string }
      | { type: "recent"; value: string }
    > = [];

    if (tagSuggestion) {
      out.push({ type: "tag", tag: tagSuggestion, label: `Go to #${tagSuggestion}` });
    }

    for (const value of recentSuggestions) out.push({ type: "recent", value });
    return out;
  }, [recentSuggestions, tagSuggestion]);

  const suggestMenuItems = useMemo(() => {
    const out: Array<
      | { type: "suggest-tag"; key: string; label: string; href: string; draftValue: string }
      | { type: "suggest-channel"; key: string; label: string; href: string; draftValue: string }
      | { type: "suggest-video"; key: string; label: string; href: string; draftValue: string }
    > = [];

    for (const t of suggest.tags) {
      const normalized = normalizeTag(t.tag);
      if (!normalized) continue;
      out.push({
        type: "suggest-tag",
        key: `tag:${normalized}`,
        label: `#${normalized}`,
        href: `/tags/${encodeURIComponent(normalized)}`,
        draftValue: `#${normalized}`,
      });
    }

    for (const c of suggest.channels) {
      if (!c.userId) continue;
      out.push({
        type: "suggest-channel",
        key: `channel:${c.userId}`,
        label: c.displayName,
        href: `/channel/${encodeURIComponent(c.userId)}`,
        draftValue: c.displayName,
      });
    }

    for (const v of suggest.videos) {
      if (!v.videoId) continue;
      out.push({
        type: "suggest-video",
        key: `video:${v.videoId}`,
        label: v.title,
        href: `/watch/${encodeURIComponent(v.videoId)}`,
        draftValue: v.title,
      });
    }

    return out;
  }, [suggest.channels, suggest.tags, suggest.videos]);

  const combinedMenuItems = useMemo(() => {
    const items: Array<
      | { type: "tag"; tag: string; label: string }
      | { type: "recent"; value: string }
      | { type: "suggest-tag"; key: string; label: string; href: string; draftValue: string }
      | { type: "suggest-channel"; key: string; label: string; href: string; draftValue: string }
      | { type: "suggest-video"; key: string; label: string; href: string; draftValue: string }
    > = [];

    for (const it of suggestMenuItems) items.push(it);
    for (const it of menuItems) items.push(it);
    return items;
  }, [menuItems, suggestMenuItems]);

  const clearQuery = useCallback(() => {
    setDraft("");
    setFilterDraft("");
    setOpen(false);
    setActiveIndex(-1);

    if (!q) return;
    router.push(
      `/${buildQueryString({
        view: view !== "videos" ? view : null,
      })}`,
    );
  }, [q, router, view]);

  const navigateView = useCallback(
    (nextView: "videos" | "groups") => {
      const trimmed = draft.trim();
      setOpen(false);
      setActiveIndex(-1);

      setDraft(trimmed);
      setFilterDraft(trimmed);

      router.push(
        `/${buildQueryString({
          q: trimmed ? trimmed : null,
          view: nextView !== "videos" ? nextView : null,
        })}`,
      );
    },
    [draft, router],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      const isSlash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey;
      const isCmdOrCtrlK =
        e.key.toLowerCase() === "k" && !e.altKey && (e.metaKey || e.ctrlKey);
      if (!isSlash && !isCmdOrCtrlK) return;

      if (isEditableElement(e.target)) return;
      if (isModalOpen()) return;

      const el = inputRef.current;
      if (!el) return;

      e.preventDefault();
      el.focus();
      try {
        el.select();
      } catch {
        // ignore
      }
      setOpen(true);
      setActiveIndex(-1);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
          value={draft}
          placeholder={placeholder}
          onChange={(e) => {
            const value = e.target.value;
            setDraft(value);
            setFilterDraft(value);
            setActiveIndex(-1);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              if (open) {
                setOpen(false);
                setActiveIndex(-1);
                setDraft(filterDraft);
                return;
              }

              if (draft.trim()) clearQuery();
              return;
            }

            if (combinedMenuItems.length === 0) return;

            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              const next =
                activeIndex >= combinedMenuItems.length - 1 ? 0 : activeIndex + 1;
              setActiveIndex(next);
              const item = combinedMenuItems[next];
              if (!item) return;
              if (item.type === "recent") setDraft(item.value);
              else if (item.type === "tag") setDraft(filterDraft);
              else setDraft(item.draftValue);
              return;
            }

            if (e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              const next =
                activeIndex <= 0 ? combinedMenuItems.length - 1 : activeIndex - 1;
              setActiveIndex(next);
              const item = combinedMenuItems[next];
              if (!item) return;
              if (item.type === "recent") setDraft(item.value);
              else if (item.type === "tag") setDraft(filterDraft);
              else setDraft(item.draftValue);
              return;
            }

            if (
              e.key === "Enter" &&
              activeIndex >= 0 &&
              activeIndex < combinedMenuItems.length
            ) {
              e.preventDefault();
              const item = combinedMenuItems[activeIndex];
              if (!item) return;
              if (item.type === "tag") {
                applyQuery(filterDraft);
                return;
              }
              if (item.type === "recent") {
                applyQuery(item.value);
                return;
              }
              applyNavigation(item.href);
            }
          }}
          className={[
            "w-full rounded-xl border border-border bg-surface-2 py-2 pl-9 pr-10 text-sm text-foreground placeholder:text-muted-foreground/70",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          ].join(" ")}
        />

        {draft.trim() ? (
          <button
            type="button"
            aria-label="Clear search"
            className="absolute inset-y-0 right-2 my-auto h-8 rounded-lg px-2 text-sm font-semibold text-muted-foreground transition hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              clearQuery();
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        ) : null}

        {open && (combinedMenuItems.length > 0 || suggestLoading || suggestError) ? (
          <div
            className={[
              "absolute left-0 right-0 top-[calc(100%+0.5rem)] z-30 overflow-hidden rounded-2xl border border-border bg-surface shadow-lg",
              "p-2",
            ].join(" ")}
          >
            <div className="max-h-64 overflow-auto">
              {suggestLoading ? (
                <div className="rounded-xl px-3 py-2 text-sm text-muted-foreground">
                  Loading suggestions…
                </div>
              ) : null}

              {!suggestLoading && suggestError ? (
                <div className="rounded-xl px-3 py-2 text-sm text-muted-foreground">
                  {suggestError}
                </div>
              ) : null}

              {!suggestLoading && !suggestError && suggestMenuItems.length > 0 ? (
                <div>
                  <div className="px-1 pb-2 text-xs font-medium text-muted-foreground">
                    Suggestions
                  </div>
                  {suggestMenuItems.map((item, idx) => {
                    const active = activeIndex === idx;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={[
                          "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium text-foreground transition",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active ? "bg-surface-2" : "hover:bg-surface-2",
                        ].join(" ")}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          inputRef.current?.focus();
                          applyNavigation(item.href);
                        }}
                      >
                        <span className="truncate">
                          {item.type === "suggest-tag" ? `Tag: ${item.label}` : null}
                          {item.type === "suggest-channel" ? `Channel: ${item.label}` : null}
                          {item.type === "suggest-video" ? `Video: ${item.label}` : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {tagSuggestion ? (
                <button
                  key={`tag:${tagSuggestion}`}
                  type="button"
                  className={[
                    "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium text-foreground transition",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    activeIndex === suggestMenuItems.length
                      ? "bg-surface-2"
                      : "hover:bg-surface-2",
                  ].join(" ")}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    inputRef.current?.focus();
                    applyQuery(filterDraft);
                  }}
                >
                  <span className="truncate">Go to #{tagSuggestion}</span>
                </button>
              ) : null}

              {recentSuggestions.length > 0 ? (
                <div className="mt-2">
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
                  {recentSuggestions.map((value, idx) => {
                    const menuIndex = suggestMenuItems.length + (tagSuggestion ? 1 : 0) + idx;
                    const active = activeIndex === menuIndex;
                    return (
                      <button
                        key={value}
                        type="button"
                        className={[
                          "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium text-foreground transition",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active ? "bg-surface-2" : "hover:bg-surface-2",
                        ].join(" ")}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          inputRef.current?.focus();
                          applyQuery(value);
                        }}
                      >
                        <span className="truncate">{value}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <button
        type="button"
        aria-label={view === "videos" ? "Show groups" : "Show videos"}
        className={[
          "inline-flex shrink-0 items-center justify-center rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-muted-foreground transition sm:hidden",
          "hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        ].join(" ")}
        onClick={() => navigateView(view === "videos" ? "groups" : "videos")}
      >
        {view === "videos" ? "Videos" : "Groups"}
      </button>

      <div className="hidden shrink-0 items-center overflow-hidden rounded-xl border border-border bg-surface sm:flex">
        {[
          { key: "videos" as const, label: "Videos" },
          { key: "groups" as const, label: "Groups" },
        ].map((item) => {
          const active = view === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className={[
                "px-3 py-2 text-sm font-medium transition",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-surface-2 text-foreground"
                  : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
              ].join(" ")}
              onClick={() => navigateView(item.key)}
            >
              {item.label}
            </button>
          );
        })}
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
