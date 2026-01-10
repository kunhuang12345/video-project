"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import UserAvatar from "@/app/_components/UserAvatar";
import VideoCover from "@/app/_components/VideoCover";
import { useGlobalMiniPlayer } from "@/app/_components/GlobalMiniPlayer";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem, type GroupVisibility } from "@/lib/groupModels";
import { useHybridList } from "@/lib/hybridList";
import { makeQrMatrix, qrMatrixToPath } from "@/lib/qrCode";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";
import {
  addToQueue,
  clearQueue,
  encodeQueueIds,
  getQueueAutoAddWatched,
  moveQueueItem,
  playNext,
  removeFromQueue,
  type QueueItem,
  useQueue,
  useQueueRepeatAll,
} from "@/lib/queue";
import { recordQueueWatchHistory } from "@/lib/queueHistory";
import { addDownload, removeDownload, useDownloads } from "@/lib/downloads";
import { formatViewCount, shortId } from "@/lib/p5Discoverability";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

type Video = {
  videoId: string;
  title: string;
  description: string;
  status: string;
  publishedAt?: string | null;
  createdAt?: string | null;
  thumbnailUrl?: string | null;
  creatorUserId?: string | null;
  creatorDisplayName?: string | null;
  creatorAvatarUrl?: string | null;
  viewCount?: number | null;
  likeCount?: number | null;
  likedByMe?: boolean;
  tags?: string[] | null;
};

type PlaybackUrlResponse = {
  url: string;
  expiresAt: string;
};

type DownloadUrlResponse = {
  url: string;
  expiresAt?: string;
};

type WatchProgressResponse = {
  videoId: string;
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: string;
};

type WatchLaterListResponse = { items?: Array<{ videoId: string }> };
type ContinueWatchingResponse = { items?: WatchProgressResponse[] };

type AutoplayState = "idle" | "playing" | "muted" | "blocked";

const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const PLAYBACK_RATE_STORAGE_KEY = "vedio.playbackRate";
const VIEWER_ID_STORAGE_KEY = "vedio.viewerId";
const AUDIO_ONLY_STORAGE_KEY = "vedio.player.audioOnly.v1";
const AUDIO_ONLY_EVENT = "vedio.player.audioOnlyChange";
const THEATRE_MODE_STORAGE_KEY = "vedio.watch.theatreMode.v1";
const AMBIENT_MODE_STORAGE_KEY = "vedio.watch.ambientMode.v1";
const CAPTIONS_ENABLED_STORAGE_KEY = "vedio.watch.cc.enabled.v1";
const CAPTION_LANG_STORAGE_KEY = "vedio.watch.cc.lang.v1";
const CAPTION_STYLE_FONT_SCALE_STORAGE_KEY = "vedio.watch.cc.style.fontScale.v1";
const CAPTION_STYLE_BG_OPACITY_STORAGE_KEY = "vedio.watch.cc.style.bgOpacity.v1";
const WATCH_ACTIONS_STORAGE_KEY = "vedio.watch.actions.v1";
const WATCH_RAIL_STORAGE_KEY = "vedio.watch.rail.v1";

const SAVE_RECENTS_STORAGE_KEY = "vedio.watch.saveRecents.v1";
const SAVE_RECENTS_VERSION = 1 as const;
const SAVE_RECENTS_MAX = 8;

const MAX_SHARE_ITEMS = 50;
const MAX_SHARE_URL_LENGTH = 1800;
const MAX_PINNED_ACTIONS = 5;
const DESKTOP_PRIMARY_ACTIONS = 4;
const MOBILE_BAR_ACTIONS = 3;

type WatchActionCategory = "Save" | "Share" | "Queue" | "Playback" | "Display" | "Panels" | "Help";

type WatchAction = {
  id: string;
  label: string;
  category: WatchActionCategory;
  keywords: string[];
  pinEligible: boolean;
  run: () => void;
  rightLabel?: string | null;
  disabled?: boolean;
};

type SaveRecentsStateV1 = {
  version: typeof SAVE_RECENTS_VERSION;
  ids: string[];
};

function readSaveRecents(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SAVE_RECENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return [];
    const obj = parsed as Partial<SaveRecentsStateV1> & Record<string, unknown>;
    if (obj.version !== SAVE_RECENTS_VERSION) return [];
    const ids = Array.isArray(obj.ids) ? obj.ids : [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const it of ids) {
      if (typeof it !== "string") continue;
      const id = it.trim();
      if (!id) continue;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
      if (out.length >= SAVE_RECENTS_MAX) break;
    }
    return out;
  } catch {
    return [];
  }
}

function writeSaveRecents(ids: string[]): void {
  if (typeof window === "undefined") return;
  const next: SaveRecentsStateV1 = { version: SAVE_RECENTS_VERSION, ids };
  try {
    window.localStorage.setItem(SAVE_RECENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
}

function sanitizeUrl(raw: string | null | undefined): string | null {
  const input = (raw ?? "").trim();
  if (!input) return null;
  try {
    const u = new URL(input);
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch {
    const idx = input.indexOf("?");
    return idx >= 0 ? input.slice(0, idx) : input;
  }
}

function normalizeStringArray(raw: unknown, limit: number): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const it of raw) {
    if (typeof it !== "string") continue;
    const trimmed = it.trim();
    if (!trimmed) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= limit) break;
  }
  return out;
}

function readPinnedActionIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(WATCH_ACTIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const ids = normalizeStringArray((parsed as { pinnedIds?: unknown })?.pinnedIds, 24);
    return ids ?? [];
  } catch {
    return [];
  }
}

type WatchRailPrefs = {
  queueOpen: boolean;
  upNextOpen: boolean;
  relatedOpen: boolean;
  moreOpen: boolean;
};

function readRailPrefs(): WatchRailPrefs {
  if (typeof window === "undefined") {
    return { queueOpen: true, upNextOpen: true, relatedOpen: true, moreOpen: true };
  }

  try {
    const raw = localStorage.getItem(WATCH_RAIL_STORAGE_KEY);
    if (!raw) return { queueOpen: true, upNextOpen: true, relatedOpen: true, moreOpen: true };
    const parsed = JSON.parse(raw) as unknown;
    const obj = parsed as Partial<Record<keyof WatchRailPrefs, unknown>>;
    return {
      queueOpen: obj.queueOpen === false ? false : true,
      upNextOpen: obj.upNextOpen === false ? false : true,
      relatedOpen: obj.relatedOpen === false ? false : true,
      moreOpen: obj.moreOpen === false ? false : true,
    };
  } catch {
    return { queueOpen: true, upNextOpen: true, relatedOpen: true, moreOpen: true };
  }
}

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithSeed<T>(items: T[], seed: number): T[] {
  if (items.length <= 1) return items;
  const next = items.slice();
  const rand = mulberry32(seed);
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = next[i];
    next[i] = next[j];
    next[j] = tmp;
  }
  return next;
}

type Chapter = { seconds: number; title: string };

function parseChaptersFromDescription(description: string): Chapter[] {
  const raw = (description ?? "").trim();
  if (!raw) return [];

  const chapters: Chapter[] = [];
  const seenSeconds = new Set<number>();

  for (const lineRaw of raw.split(/\r?\n/)) {
    const line = lineRaw.trimEnd();
    if (!line.trim()) continue;

    const hms = line.match(/^\s*(\d{1,2}):(\d{2}):(\d{2})(?:\s+|$)(.*)$/);
    if (hms) {
      const hours = Number(hms[1]);
      const minutes = Number(hms[2]);
      const seconds = Number(hms[3]);
      if (!Number.isFinite(hours) || hours < 0) continue;
      if (!Number.isFinite(minutes) || minutes < 0 || minutes >= 60) continue;
      if (!Number.isFinite(seconds) || seconds < 0 || seconds >= 60) continue;

      const total = Math.floor(hours * 3600 + minutes * 60 + seconds);
      if (seenSeconds.has(total)) continue;
      seenSeconds.add(total);
      chapters.push({ seconds: total, title: (hms[4] ?? "").trim() || "Chapter" });
      continue;
    }

    const ms = line.match(/^\s*(\d{1,3}):(\d{2})(?:\s+|$)(.*)$/);
    if (ms) {
      const minutes = Number(ms[1]);
      const seconds = Number(ms[2]);
      if (!Number.isFinite(minutes) || minutes < 0) continue;
      if (!Number.isFinite(seconds) || seconds < 0 || seconds >= 60) continue;

      const total = Math.floor(minutes * 60 + seconds);
      if (seenSeconds.has(total)) continue;
      seenSeconds.add(total);
      chapters.push({ seconds: total, title: (ms[3] ?? "").trim() || "Chapter" });
    }
  }

  return chapters.sort((a, b) => a.seconds - b.seconds).slice(0, 50);
}

type TranscriptCue = {
  startSeconds: number;
  endSeconds: number;
  text: string;
};

function parseVttTimestamp(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;

  const parts = text.split(":");
  if (parts.length !== 2 && parts.length !== 3) return null;

  const [a, b, c] = parts.length === 3 ? parts : ["0", parts[0], parts[1]];
  const hours = Number(a);
  const minutes = Number(b);
  if (!Number.isFinite(hours) || hours < 0) return null;
  if (!Number.isFinite(minutes) || minutes < 0 || minutes >= 60) return null;

  const secParts = String(c).split(/[.,]/);
  const seconds = Number(secParts[0]);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds >= 60) return null;

  let ms = 0;
  if (secParts.length > 1) {
    const rawMs = secParts[1] ?? "";
    const trimmed = rawMs.slice(0, 3).padEnd(3, "0");
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 0) ms = Math.min(999, Math.floor(parsed));
  }

  return hours * 3600 + minutes * 60 + seconds + ms / 1000;
}

function parseVttCues(vttText: string): TranscriptCue[] {
  const lines = String(vttText ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const cues: TranscriptCue[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (!line.includes("-->")) continue;

    const parts = line.split("-->");
    if (parts.length < 2) continue;

    const startRaw = (parts[0] ?? "").trim();
    const endWithSettings = (parts[1] ?? "").trim();
    const endRaw = endWithSettings.split(/\s+/)[0] ?? "";

    const startSeconds = parseVttTimestamp(startRaw);
    const endSeconds = parseVttTimestamp(endRaw);
    if (startSeconds === null || endSeconds === null) continue;
    if (!(endSeconds > startSeconds)) continue;

    const textParts: string[] = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      const bodyLine = lines[j] ?? "";
      if (!bodyLine.trim()) {
        i = j;
        break;
      }
      textParts.push(bodyLine.trim());
    }

    const text = textParts.join(" ").trim();
    if (!text) continue;

    cues.push({
      startSeconds: Math.max(0, startSeconds),
      endSeconds: Math.max(0, endSeconds),
      text,
    });
  }

  return cues.slice(0, 2000);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderHighlightedText(text: string, query: string): ReactNode {
  const q = query.trim();
  if (!q) return text;

  const re = new RegExp(escapeRegExp(q), "gi");
  const parts: React.ReactNode[] = [];

  let lastIndex = 0;
  for (;;) {
    const m = re.exec(text);
    if (!m) break;

    const idx = m.index ?? -1;
    if (idx < 0) break;

    const before = text.slice(lastIndex, idx);
    if (before) parts.push(before);

    const match = text.slice(idx, idx + m[0].length);
    parts.push(
      <mark key={`${idx}-${match}`} className="rounded bg-yellow-200/70 px-0.5 text-black">
        {match}
      </mark>,
    );

    lastIndex = idx + m[0].length;
    if (re.lastIndex <= idx) re.lastIndex = idx + m[0].length;
  }

  const rest = text.slice(lastIndex);
  if (rest) parts.push(rest);

  return parts.length ? parts : text;
}

function extractStructuredChapters(data: unknown): Chapter[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const itemsRaw = raw.items;
  if (!Array.isArray(itemsRaw)) return [];

  const out: Chapter[] = [];
  for (const it of itemsRaw) {
    if (!it || typeof it !== "object") continue;
    const obj = it as Record<string, unknown>;
    const tSecondsRaw = obj.tSeconds ?? obj.seconds ?? obj.t ?? null;
    const titleRaw = obj.title ?? obj.name ?? null;

    const seconds =
      typeof tSecondsRaw === "number" ? tSecondsRaw : Number(tSecondsRaw);
    const title = typeof titleRaw === "string" ? titleRaw.trim() : "";

    if (!Number.isFinite(seconds) || seconds < 0) continue;
    if (!title) continue;
    out.push({ seconds: Math.floor(seconds), title });
  }

  out.sort((a, b) => a.seconds - b.seconds);
  const uniq: Chapter[] = [];
  const seen = new Set<number>();
  for (const ch of out) {
    if (seen.has(ch.seconds)) continue;
    seen.add(ch.seconds);
    uniq.push(ch);
  }
  return uniq.slice(0, 100);
}

type CaptionTrack = { lang: string; label: string; url: string; expiresAt?: string | null };

function extractCaptionTracks(data: unknown): CaptionTrack[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const itemsRaw = raw.items;
  if (!Array.isArray(itemsRaw)) return [];

  const next: CaptionTrack[] = [];
  for (const it of itemsRaw) {
    if (!it || typeof it !== "object") continue;
    const obj = it as Record<string, unknown>;
    const lang =
      typeof obj.lang === "string"
        ? obj.lang.trim()
        : typeof obj.language === "string"
          ? obj.language.trim()
          : "";
    const url = typeof obj.url === "string" ? obj.url.trim() : "";
    if (!lang || !url) continue;
    const label = typeof obj.label === "string" ? obj.label.trim() : "";
    const expiresAt = typeof obj.expiresAt === "string" ? obj.expiresAt : null;
    next.push({ lang, label: label || lang, url, expiresAt });
  }

  return next;
}

type StoryboardItem = { t: number; url: string; expiresAt?: string | null };
type Storyboard = {
  intervalSeconds: number;
  width: number;
  height: number;
  items: StoryboardItem[];
};

function extractStoryboard(data: unknown): Storyboard | null {
  if (!data || typeof data !== "object") return null;
  const raw = data as Record<string, unknown>;

  const intervalSecondsRaw = raw.intervalSeconds;
  const widthRaw = raw.width;
  const heightRaw = raw.height;

  const intervalSeconds =
    typeof intervalSecondsRaw === "number" ? intervalSecondsRaw : Number(intervalSecondsRaw);
  const width = typeof widthRaw === "number" ? widthRaw : Number(widthRaw);
  const height = typeof heightRaw === "number" ? heightRaw : Number(heightRaw);
  if (!Number.isFinite(intervalSeconds) || intervalSeconds <= 0) return null;
  if (!Number.isFinite(width) || width <= 0) return null;
  if (!Number.isFinite(height) || height <= 0) return null;

  const itemsRaw = raw.items;
  if (!Array.isArray(itemsRaw)) return null;

  const items: StoryboardItem[] = [];
  for (const it of itemsRaw) {
    if (!it || typeof it !== "object") continue;
    const obj = it as Record<string, unknown>;
    const tRaw = obj.t;
    const url = typeof obj.url === "string" ? obj.url.trim() : "";
    const t = typeof tRaw === "number" ? tRaw : Number(tRaw);
    if (!Number.isFinite(t) || t < 0 || !url) continue;
    const expiresAt = typeof obj.expiresAt === "string" ? obj.expiresAt : null;
    items.push({ t: Math.floor(t), url, expiresAt });
  }

  if (items.length === 0) return null;
  items.sort((a, b) => a.t - b.t);
  return { intervalSeconds: Math.floor(intervalSeconds), width: Math.floor(width), height: Math.floor(height), items };
}

function getOrCreateViewerId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const existing = (localStorage.getItem(VIEWER_ID_STORAGE_KEY) ?? "").trim();
    if (existing) return existing;

    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    localStorage.setItem(VIEWER_ID_STORAGE_KEY, id);
    return id;
  } catch {
    return null;
  }
}

type VideoGroupsResponse = { items?: Array<{ groupId?: string; name?: string }> };

function extractVideoGroupMap(data: unknown): {
  ids: string[];
  namesById: Record<string, string>;
} {
  if (!data || typeof data !== "object") return { ids: [], namesById: {} };
  const raw = data as VideoGroupsResponse;
  const items = Array.isArray(raw.items) ? raw.items : [];

  const ids: string[] = [];
  const namesById: Record<string, string> = {};
  for (const it of items) {
    const groupId = typeof it?.groupId === "string" ? it.groupId : null;
    const name = typeof it?.name === "string" ? it.name : null;
    if (!groupId) continue;
    ids.push(groupId);
    if (name) namesById[groupId] = name;
  }

  return { ids, namesById };
}

function safeVideoItems(data: unknown): VideoListItem[] {
  return extractVideoItems(data).map((v) => ({
    videoId: v.videoId,
    title: typeof v.title === "string" && v.title.trim() ? v.title : v.videoId,
    description: typeof v.description === "string" ? v.description : "",
    status: typeof v.status === "string" ? v.status : "",
    publishedAt: v.publishedAt ?? null,
    createdAt: v.createdAt ?? null,
    thumbnailUrl: v.thumbnailUrl ?? null,
    creatorUserId:
      typeof (v as { creatorUserId?: unknown }).creatorUserId === "string"
        ? ((v as { creatorUserId?: unknown }).creatorUserId as string)
        : null,
    creatorDisplayName:
      typeof (v as { creatorDisplayName?: unknown }).creatorDisplayName === "string"
        ? ((v as { creatorDisplayName?: unknown }).creatorDisplayName as string)
        : null,
    creatorAvatarUrl:
      typeof (v as { creatorAvatarUrl?: unknown }).creatorAvatarUrl === "string"
        ? ((v as { creatorAvatarUrl?: unknown }).creatorAvatarUrl as string)
        : null,
    viewCount: (() => {
      const raw = (v as { viewCount?: unknown }).viewCount;
      const n = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isFinite(n) || n < 0) return null;
      return Math.floor(n);
    })(),
    tags: (() => {
      const raw = (v as { tags?: unknown }).tags;
      if (!Array.isArray(raw)) return null;
      return raw
        .filter((it): it is string => typeof it === "string" && Boolean(it.trim()))
        .slice(0, 20);
    })(),
  }));
}

function MoreVideoRow({ video, href }: { video: VideoListItem; href?: string }) {
  return (
    <Link
      href={href ?? `/watch/${encodeURIComponent(video.videoId)}`}
      className="group flex gap-2 rounded-xl border border-border bg-surface p-2 transition hover:border-muted-foreground/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="w-28 shrink-0 overflow-hidden rounded-lg border border-border bg-surface-2 sm:w-32">
        <VideoCover thumbnailUrl={video.thumbnailUrl} />
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{video.title}</div>
        <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
          {video.description || "—"}
        </div>
      </div>
    </Link>
  );
}

function normalizeQueueTitle(item: QueueItem): string {
  const title = (item.title ?? "").trim();
  return title ? title : item.videoId;
}

export default function WatchClient({
  videoId,
  groupId,
}: {
  videoId: string;
  groupId?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia("(min-width: 1024px)");

    const apply = () => setIsDesktop(mql.matches);
    apply();

    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", apply);
      return () => mql.removeEventListener("change", apply);
    }

    mql.addListener(apply);
    return () => mql.removeListener(apply);
  }, []);

  const [theatreMode, setTheatreMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(THEATRE_MODE_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(THEATRE_MODE_STORAGE_KEY, theatreMode ? "1" : "0");
    } catch {
      // ignore storage failures
    }
  }, [theatreMode]);

  const [ambientMode, setAmbientMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(AMBIENT_MODE_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(AMBIENT_MODE_STORAGE_KEY, ambientMode ? "1" : "0");
    } catch {
      // ignore storage failures
    }
  }, [ambientMode]);

  const theatreEnabled = isDesktop && theatreMode;
  const ambientEnabled = isDesktop && ambientMode;

  const [audioOnlyMode, setAudioOnlyMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(AUDIO_ONLY_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const apply = () => {
      try {
        setAudioOnlyMode(localStorage.getItem(AUDIO_ONLY_STORAGE_KEY) === "1");
      } catch {
        // ignore
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key !== AUDIO_ONLY_STORAGE_KEY) return;
      apply();
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener(AUDIO_ONLY_EVENT, apply);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(AUDIO_ONLY_EVENT, apply);
    };
  }, []);

  const toggleAudioOnlyMode = useCallback(() => {
    const next = !audioOnlyMode;
    setAudioOnlyMode(next);
    try {
      localStorage.setItem(AUDIO_ONLY_STORAGE_KEY, next ? "1" : "0");
      window.dispatchEvent(new CustomEvent(AUDIO_ONLY_EVENT, { detail: { enabled: next } }));
    } catch {
      // ignore
    }
    toast({
      variant: "info",
      title: next ? "Audio-only enabled." : "Audio-only disabled.",
      description: next ? "Video is hidden but audio continues." : "Video is visible again.",
      durationMs: 2500,
    });
  }, [audioOnlyMode, toast]);

  const normalizedGroupId = useMemo(() => {
    const trimmed = (groupId ?? "").trim();
    return trimmed ? trimmed : null;
  }, [groupId]);

  const groupContextQuery = useMemo(() => {
    if (!normalizedGroupId) return null;
    const params = new URLSearchParams();
    params.set("groupId", normalizedGroupId);

    const shuffleRaw = (searchParams.get("shuffle") ?? "").trim().toLowerCase();
    const shuffleEnabled = shuffleRaw === "1" || shuffleRaw === "true" || shuffleRaw === "yes";
    if (!shuffleEnabled) return params.toString();

    const seedRaw = (searchParams.get("seed") ?? "").trim();
    const seed = Number(seedRaw);
    if (!Number.isFinite(seed)) return params.toString();

    params.set("shuffle", "1");
    params.set("seed", String(Math.floor(seed)));
    return params.toString();
  }, [normalizedGroupId, searchParams]);

  const groupShuffleSeed = useMemo(() => {
    if (!groupContextQuery) return null;
    const params = new URLSearchParams(groupContextQuery);
    if (params.get("shuffle") !== "1") return null;
    const raw = (params.get("seed") ?? "").trim();
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    return Math.floor(n);
  }, [groupContextQuery]);

  const watchPath = useMemo(() => {
    const base = `/watch/${encodeURIComponent(videoId)}`;
    if (!groupContextQuery) return base;
    return `${base}?${groupContextQuery}`;
  }, [groupContextQuery, videoId]);

  const startAtSeconds = useMemo(() => {
    const raw = (searchParams.get("t") ?? "").trim();
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.floor(n);
  }, [searchParams]);

  const endAtSeconds = useMemo(() => {
    const raw = (searchParams.get("end") ?? "").trim();
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return null;
    const end = Math.floor(n);
    if (startAtSeconds !== null && end <= startAtSeconds) return null;
    return end;
  }, [searchParams, startAtSeconds]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<Video | null>(null);
  const [playback, setPlayback] = useState<PlaybackUrlResponse | null>(null);
  const [playbackRefreshBusy, setPlaybackRefreshBusy] = useState(false);

  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const playbackRateHydratedRef = useRef(false);
  const refreshPlaybackInFlightRef = useRef<Promise<void> | null>(null);

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(
    () => (token ? bearerToken(token) : null),
    [token],
  );
  const [isAdmin, setIsAdmin] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);

  const {
    videoRef,
    videoEpoch,
    miniEnabled,
    setMiniEnabled,
    setDockTarget,
    setActive,
    clearWatchHandlers,
    sleepTimer,
    sleepRemainingMs,
    setSleepTimerMinutes,
    setSleepTimerEndOfVideo,
    clearSleepTimer,
    abRepeat,
    setAbRepeatEnabled,
    setAbRepeatA,
    setAbRepeatB,
    clearAbRepeat,
  } = useGlobalMiniPlayer();
  const [autoplay, setAutoplay] = useState<AutoplayState>("idle");
  const [pipActive, setPipActive] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsButtonRef = useRef<HTMLButtonElement | null>(null);
  const actionsSearchRef = useRef<HTMLInputElement | null>(null);
  const [actionsQuery, setActionsQuery] = useState("");
  const [actionsEditMode, setActionsEditMode] = useState(false);
  const [actionsActiveIndex, setActionsActiveIndex] = useState(0);
  const actionsItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const shareButtonRef = useRef<HTMLButtonElement | null>(null);
  const [clipStartSeconds, setClipStartSeconds] = useState<number | null>(null);
  const [clipEndSeconds, setClipEndSeconds] = useState<number | null>(null);
  const shareUrlInputRef = useRef<HTMLInputElement | null>(null);
  const [shareVariant, setShareVariant] = useState<"plain" | "time" | "clip">("plain");
  const [shareTimeSeconds, setShareTimeSeconds] = useState(0);
  const [shareIncludeContext, setShareIncludeContext] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportBundleText, setReportBundleText] = useState<string | null>(null);
  const reportTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [sleepTimerOpen, setSleepTimerOpen] = useState(false);
  const [abRepeatOpen, setAbRepeatOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const [pinnedActionIds, setPinnedActionIds] = useState<string[]>(() => {
    const stored = readPinnedActionIds();
    if (stored.length > 0) return stored.slice(0, 24);
    return ["like", "save", "share", "watchLater"];
  });

  useEffect(() => {
    try {
      localStorage.setItem(WATCH_ACTIONS_STORAGE_KEY, JSON.stringify({ pinnedIds: pinnedActionIds }));
    } catch {
      // ignore storage failures
    }
  }, [pinnedActionIds]);

  const [railPrefs, setRailPrefs] = useState<WatchRailPrefs>(() => readRailPrefs());

  useEffect(() => {
    try {
      localStorage.setItem(WATCH_RAIL_STORAGE_KEY, JSON.stringify(railPrefs));
    } catch {
      // ignore storage failures
    }
  }, [railPrefs]);

  const sleepTimerLabel = useMemo(() => {
    if (sleepTimer.mode === "off") return "Sleep off";
    if (sleepTimer.mode === "end") return "Sleep end";
    const seconds = Math.max(0, Math.ceil((sleepRemainingMs ?? 0) / 1000));
    return `Sleep ${formatSeconds(seconds)}`;
  }, [sleepRemainingMs, sleepTimer.mode]);

  const abRepeatLabel = useMemo(
    () => (abRepeat.enabled ? "A–B on" : "A–B off"),
    [abRepeat.enabled],
  );

  const onSetAbRepeatA = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    const t = Math.max(0, Math.round((Number(el.currentTime) || 0) * 10) / 10);
    setAbRepeatA(t);

    const b = abRepeat.bSeconds;
    if (b != null && b <= t) {
      setAbRepeatB(null);
      setAbRepeatEnabled(false);
      toast({
        variant: "error",
        title: "A–B repeat cleared.",
        description: "B must be greater than A.",
      });
    }
  }, [abRepeat.bSeconds, setAbRepeatA, setAbRepeatB, setAbRepeatEnabled, toast, videoRef]);

  const onSetAbRepeatB = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    const a = abRepeat.aSeconds;
    if (a == null) {
      toast({ variant: "error", title: "Set A first." });
      return;
    }
    const t = Math.max(0, Math.round((Number(el.currentTime) || 0) * 10) / 10);
    if (t <= a) {
      setAbRepeatB(null);
      setAbRepeatEnabled(false);
      toast({ variant: "error", title: "Invalid B.", description: "B must be greater than A." });
      return;
    }
    setAbRepeatB(t);
    setAbRepeatEnabled(true);
  }, [abRepeat.aSeconds, setAbRepeatB, setAbRepeatEnabled, toast, videoRef]);

  const onClearAbRepeat = useCallback(() => {
    clearAbRepeat();
    toast({ variant: "info", title: "A–B repeat cleared." });
  }, [clearAbRepeat, toast]);

  const onToggleAbRepeat = useCallback(
    (enabled: boolean) => {
      if (!enabled) {
        setAbRepeatEnabled(false);
        return;
      }

      const a = abRepeat.aSeconds;
      const b = abRepeat.bSeconds;
      if (a == null || b == null || b <= a) {
        toast({
          variant: "error",
          title: "Invalid A–B points.",
          description: "Set A and B (B > A) before enabling loop.",
        });
        return;
      }
      setAbRepeatEnabled(true);
    },
    [abRepeat.aSeconds, abRepeat.bSeconds, setAbRepeatEnabled, toast],
  );

  const [captionTracks, setCaptionTracks] = useState<CaptionTrack[]>([]);
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(CAPTIONS_ENABLED_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [captionLang, setCaptionLang] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return (localStorage.getItem(CAPTION_LANG_STORAGE_KEY) ?? "").trim() || null;
    } catch {
      return null;
    }
  });
  const [captionFontScale, setCaptionFontScale] = useState<number>(() => {
    if (typeof window === "undefined") return 1;
    try {
      const raw = localStorage.getItem(CAPTION_STYLE_FONT_SCALE_STORAGE_KEY);
      const n = raw == null ? NaN : Number(raw);
      return Number.isFinite(n) && n > 0 ? n : 1;
    } catch {
      return 1;
    }
  });
  const [captionBgOpacity, setCaptionBgOpacity] = useState<number>(() => {
    if (typeof window === "undefined") return 0.6;
    try {
      const raw = localStorage.getItem(CAPTION_STYLE_BG_OPACITY_STORAGE_KEY);
      const n = raw == null ? NaN : Number(raw);
      return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.6;
    } catch {
      return 0.6;
    }
  });
  const [captionStyleOpen, setCaptionStyleOpen] = useState(false);

  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [transcriptCues, setTranscriptCues] = useState<TranscriptCue[]>([]);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [transcriptReloadToken, setTranscriptReloadToken] = useState(0);

  const [structuredChapters, setStructuredChapters] = useState<Chapter[]>([]);
  const [structuredChaptersLoading, setStructuredChaptersLoading] = useState(false);

  const [playbackSeconds, setPlaybackSeconds] = useState(0);
  const playbackSecondsLastRef = useRef(0);

  const [storyboard, setStoryboard] = useState<Storyboard | null>(null);

  const userPausedRef = useRef(false);
  const viewerIdRef = useRef<string | null>(null);
  const viewRecordedRef = useRef(false);

  const [resumeAt, setResumeAt] = useState<number | null>(null);
  const resumeAppliedRef = useRef(false);
  const lastProgressSentAtRef = useRef(0);
  const lastProgressSentPosRef = useRef(0);

  const [watchLater, setWatchLater] = useState<boolean | null>(null);
  const [watchLaterBusy, setWatchLaterBusy] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);

  const [myGroups, setMyGroups] = useState<GroupListItem[]>([]);
  const [myGroupsLoading, setMyGroupsLoading] = useState(false);
  const [myGroupsError, setMyGroupsError] = useState<string | null>(null);
  const myGroupsFetchedRef = useRef(false);

  const [videoGroupIds, setVideoGroupIds] = useState<string[]>([]);
  const [videoGroupNamesById, setVideoGroupNamesById] = useState<Record<string, string>>(
    {},
  );
  const [videoGroupsLoading, setVideoGroupsLoading] = useState(false);
  const [videoGroupsForbidden, setVideoGroupsForbidden] = useState(false);

  const [groupBusyById, setGroupBusyById] = useState<Record<string, boolean>>({});
  const [groupErrorById, setGroupErrorById] = useState<Record<string, string>>({});
  const [groupEditBlocked, setGroupEditBlocked] = useState(false);
  const [groupsQuery, setGroupsQuery] = useState("");
  const [saveRecentIds, setSaveRecentIds] = useState<string[]>(() => readSaveRecents());
  const [createGroupName, setCreateGroupName] = useState("");
  const [createGroupVisibility, setCreateGroupVisibility] = useState<GroupVisibility>("private");
  const [createGroupBusy, setCreateGroupBusy] = useState(false);

  const [contextGroupName, setContextGroupName] = useState<string | null>(null);
  const [contextVideos, setContextVideos] = useState<VideoListItem[]>([]);
  const [contextLoading, setContextLoading] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);

  const [autoplayNextEnabled, setAutoplayNextEnabled] = useState(true);
  const [upNextVisible, setUpNextVisible] = useState(false);
  const [upNextCountdownSeconds, setUpNextCountdownSeconds] = useState<number | null>(
    null,
  );

  const creatorUserId = useMemo(() => {
    const raw = (video?.creatorUserId ?? "").trim();
    return raw ? raw : null;
  }, [video?.creatorUserId]);

  const videoTags = useMemo(() => {
    const raw = video?.tags;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((it): it is string => typeof it === "string" && Boolean(it.trim()))
      .slice(0, 10);
  }, [video?.tags]);

  const primaryTag = useMemo(() => videoTags[0] ?? null, [videoTags]);

  const moreVideos = useHybridList<VideoListItem>({
    enabled: true,
    key: `watch-more:${videoId}`,
    endpoint: "/v1/videos",
    baseQuery: "",
    pageSize: 12,
    maxLimit: 60,
    extractItems: extractVideoItems,
  });

  const moreVideoItems = useMemo(() => {
    const filtered = moreVideos.items.filter((v) => v.videoId !== videoId);
    return filtered.slice(0, 10);
  }, [moreVideos.items, videoId]);

  const moreNextVideo = useMemo(() => moreVideoItems[0] ?? null, [moreVideoItems]);

  const queue = useQueue();
  const queueItems = queue.items;
  const repeatAll = useQueueRepeatAll();
  const downloads = useDownloads();

  const queueIndex = useMemo(
    () => queueItems.findIndex((it) => it.videoId === videoId),
    [queueItems, videoId],
  );

  type PlaySource = "queue" | "group" | "browse";

  const hasQueueContext = queueIndex >= 0;
  const hasGroupContext = Boolean(normalizedGroupId);

  const [playSource, setPlaySource] = useState<PlaySource>(() => {
    if (hasGroupContext) return "group";
    if (hasQueueContext) return "queue";
    return "browse";
  });

  useEffect(() => {
    setPlaySource((prev) => {
      if (prev === "queue" && hasQueueContext) return prev;
      if (prev === "group" && hasGroupContext) return prev;
      if (hasGroupContext) return "group";
      if (hasQueueContext) return "queue";
      return "browse";
    });
  }, [hasGroupContext, hasQueueContext]);

  const queueCurrentItem = useMemo(() => {
    if (queueIndex < 0) return null;
    return queueItems[queueIndex] ?? null;
  }, [queueIndex, queueItems]);

  const downloaded = useMemo(
    () => downloads.some((it) => it.videoId === videoId),
    [downloads, videoId],
  );

  const queueNextItem = useMemo(() => {
    if (queueIndex < 0) return null;

    const next = queueItems[queueIndex + 1] ?? null;
    if (next) return next;
    if (!repeatAll) return null;
    return queueItems[0] ?? null;
  }, [queueIndex, queueItems, repeatAll]);

  const queueNextVideo = useMemo<VideoListItem | null>(() => {
    if (!queueNextItem) return null;
    return {
      videoId: queueNextItem.videoId,
      title: normalizeQueueTitle(queueNextItem),
      description: "",
      status: "published",
      publishedAt: null,
      createdAt: null,
      thumbnailUrl: queueNextItem.thumbnailUrl ?? null,
    };
  }, [queueNextItem]);

  const queuePrevItem = useMemo(() => {
    if (queueIndex <= 0) return null;
    return queueItems[queueIndex - 1] ?? null;
  }, [queueIndex, queueItems]);

  const queuePrevVideo = useMemo<VideoListItem | null>(() => {
    if (!queuePrevItem) return null;
    return {
      videoId: queuePrevItem.videoId,
      title: normalizeQueueTitle(queuePrevItem),
      description: "",
      status: "published",
      publishedAt: null,
      createdAt: null,
      thumbnailUrl: queuePrevItem.thumbnailUrl ?? null,
    };
  }, [queuePrevItem]);

  const contextItems = useMemo(() => {
    if (!normalizedGroupId) return [];
    if (contextVideos.length === 0) return [];
    const idx = contextVideos.findIndex((v) => v.videoId === videoId);
    if (idx < 0) return [];
    return contextVideos.slice(idx + 1).filter((v) => v.videoId !== videoId).slice(0, 10);
  }, [contextVideos, normalizedGroupId, videoId]);

  const contextNextVideo = useMemo(() => contextItems[0] ?? null, [contextItems]);

  const contextPrevVideo = useMemo(() => {
    if (!normalizedGroupId) return null;
    if (contextVideos.length === 0) return null;
    const idx = contextVideos.findIndex((v) => v.videoId === videoId);
    if (idx <= 0) return null;
    const prev = contextVideos[idx - 1] ?? null;
    if (!prev || prev.videoId === videoId) return null;
    return prev;
  }, [contextVideos, normalizedGroupId, videoId]);

  const nextVideo = useMemo(() => {
    if (playSource === "queue") return queueNextVideo ?? moreNextVideo;
    if (playSource === "group") return contextNextVideo ?? moreNextVideo;
    return moreNextVideo;
  }, [contextNextVideo, moreNextVideo, playSource, queueNextVideo]);

  const prevVideo = useMemo(() => {
    if (playSource === "queue") return queuePrevVideo ?? null;
    if (playSource === "group") return contextPrevVideo ?? null;
    return null;
  }, [contextPrevVideo, playSource, queuePrevVideo]);

  const showMoreRail = useMemo(
    () => !moreVideos.error && (moreVideos.loading || moreVideoItems.length > 0),
    [moreVideoItems.length, moreVideos.error, moreVideos.loading],
  );

  const relatedByCreator = useHybridList<VideoListItem>({
    enabled: Boolean(creatorUserId),
    key: `watch-related-creator:${videoId}:${creatorUserId ?? ""}`,
    endpoint: creatorUserId
      ? `/v1/users/${encodeURIComponent(creatorUserId)}/videos`
      : "/v1/videos",
    baseQuery: "",
    pageSize: 12,
    maxLimit: 60,
    notFoundMessage: "",
    extractItems: extractVideoItems,
  });

  const relatedByTag = useHybridList<VideoListItem>({
    enabled: Boolean(primaryTag),
    key: `watch-related-tag:${videoId}:${primaryTag ?? ""}`,
    endpoint: primaryTag ? `/v1/tags/${encodeURIComponent(primaryTag)}` : "/v1/videos",
    baseQuery: "",
    pageSize: 12,
    maxLimit: 60,
    notFoundMessage: "",
    extractItems: extractVideoItems,
  });

  const related = useMemo(() => {
    const items: VideoListItem[] = [];
    const seen = new Set<string>();
    let fromCreator = false;
    let fromTag = false;

    for (const v of relatedByCreator.items) {
      if (!v?.videoId) continue;
      if (v.videoId === videoId) continue;
      if (seen.has(v.videoId)) continue;
      seen.add(v.videoId);
      items.push(v);
      fromCreator = true;
      if (items.length >= 10) break;
    }

    if (items.length < 10) {
      for (const v of relatedByTag.items) {
        if (!v?.videoId) continue;
        if (v.videoId === videoId) continue;
        if (seen.has(v.videoId)) continue;
        seen.add(v.videoId);
        items.push(v);
        fromTag = true;
        if (items.length >= 10) break;
      }
    }

    return { items, fromCreator, fromTag };
  }, [relatedByCreator.items, relatedByTag.items, videoId]);

  const relatedSubtitle = useMemo(() => {
    const parts: string[] = [];
    if (related.fromCreator) parts.push("Creator");
    if (related.fromTag) parts.push("Tag");
    return parts.length > 0 ? parts.join(" · ") : "—";
  }, [related.fromCreator, related.fromTag]);

  const showRelatedRail = useMemo(
    () =>
      related.items.length > 0 || relatedByCreator.loading || relatedByTag.loading,
    [related.items.length, relatedByCreator.loading, relatedByTag.loading],
  );

  const showLatestRail = useMemo(
    () => !showRelatedRail && showMoreRail,
    [showMoreRail, showRelatedRail],
  );

  const showQueueRail = queueItems.length > 0;

  const parsedChapters = useMemo(() => parseChaptersFromDescription(video?.description ?? ""), [
    video?.description,
  ]);

  useEffect(() => {
    setStructuredChapters([]);
    setStructuredChaptersLoading(false);

    const ac = new AbortController();
    (async () => {
      try {
        setStructuredChaptersLoading(true);
        const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/chapters`), {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });

        if (res.status === 404) return;
        if (!res.ok) return;

        const data = (await res.json()) as unknown;
        setStructuredChapters(extractStructuredChapters(data));
      } catch {
        // ignore; chapters are optional
      } finally {
        setStructuredChaptersLoading(false);
      }
    })();

    return () => ac.abort();
  }, [videoEpoch, videoId, videoRef]);

  const chapters = useMemo(
    () => (structuredChapters.length > 0 ? structuredChapters : parsedChapters),
    [parsedChapters, structuredChapters],
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    const onTimeUpdate = () => {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const last = playbackSecondsLastRef.current;
      if (last && now - last < 250) return;
      playbackSecondsLastRef.current = now;
      setPlaybackSeconds(Number.isFinite(el.currentTime) ? el.currentTime : 0);
    };

    onTimeUpdate();
    el.addEventListener("timeupdate", onTimeUpdate);
    return () => el.removeEventListener("timeupdate", onTimeUpdate);
  }, [playback?.url, videoEpoch, videoId, videoRef]);

  const onJumpToChapter = useCallback(
    (seconds: number) => {
      const el = videoRef.current;
      if (!el) return;
      if (!Number.isFinite(seconds) || seconds < 0) return;

      const duration = Number.isFinite(el.duration) ? el.duration : null;
      const safe = duration === null ? seconds : Math.max(0, Math.min(seconds, duration));
      el.currentTime = safe;
    },
    [videoRef],
  );

  const activeChapterIndex = useMemo(() => {
    if (chapters.length < 2) return null;
    if (!Number.isFinite(playbackSeconds) || playbackSeconds < 0) return null;
    let idx = 0;
    for (let i = 0; i < chapters.length; i += 1) {
      const s = chapters[i]?.seconds ?? 0;
      if (playbackSeconds + 0.0001 >= s) idx = i;
      else break;
    }
    return idx;
  }, [chapters, playbackSeconds]);

  const activeChapterSeconds = useMemo(() => {
    if (activeChapterIndex === null) return null;
    return chapters[activeChapterIndex]?.seconds ?? null;
  }, [activeChapterIndex, chapters]);

  // Rail collapse/sticky state is controlled by `railPrefs` (persisted per device).

  useEffect(() => {
    setPipActive(false);
    setClipStartSeconds(null);
    setClipEndSeconds(null);

    const el = videoRef.current;
    if (!el) return;

    const onEnter = () => setPipActive(true);
    const onLeave = () => setPipActive(false);

    el.addEventListener("enterpictureinpicture", onEnter);
    el.addEventListener("leavepictureinpicture", onLeave);
    return () => {
      el.removeEventListener("enterpictureinpicture", onEnter);
      el.removeEventListener("leavepictureinpicture", onLeave);
    };
  }, [videoEpoch, videoId, videoRef]);

  const groupNameById = useMemo(() => {
    const next: Record<string, string> = { ...videoGroupNamesById };
    for (const g of myGroups) {
      next[g.groupId] = g.name;
    }
    return next;
  }, [myGroups, videoGroupNamesById]);

  const selectedGroupIds = useMemo(() => new Set(videoGroupIds), [videoGroupIds]);

  const groupBadges = useMemo(
    () =>
      videoGroupIds.map((groupId) => ({
        groupId,
        name: groupNameById[groupId] ?? groupId,
      })),
    [groupNameById, videoGroupIds],
  );

  const filteredGroups = useMemo(() => {
    const q = groupsQuery.trim().toLowerCase();
    if (!q) return myGroups;
    return myGroups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groupsQuery, myGroups]);

  const recentGroups = useMemo(() => {
    if (saveRecentIds.length === 0) return [];
    const byId = new Map<string, GroupListItem>();
    for (const g of myGroups) byId.set(g.groupId, g);
    const out: GroupListItem[] = [];
    const seen = new Set<string>();
    for (const id of saveRecentIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const g = byId.get(id);
      if (!g) continue;
      out.push(g);
      if (out.length >= SAVE_RECENTS_MAX) break;
    }
    return out;
  }, [myGroups, saveRecentIds]);

  const filteredGroupsWithoutRecents = useMemo(() => {
    if (recentGroups.length === 0) return filteredGroups;
    const recentSet = new Set(recentGroups.map((g) => g.groupId));
    return filteredGroups.filter((g) => !recentSet.has(g.groupId));
  }, [filteredGroups, recentGroups]);

  const canEditGroups = useMemo(
    () => Boolean(authHeader && !videoGroupsForbidden && !groupEditBlocked),
    [authHeader, groupEditBlocked, videoGroupsForbidden],
  );

  const selectedCaption = useMemo(() => {
    if (captionTracks.length === 0) return null;
    if (!captionLang) return captionTracks[0] ?? null;
    return captionTracks.find((t) => t.lang === captionLang) ?? captionTracks[0] ?? null;
  }, [captionLang, captionTracks]);

  useEffect(() => {
    if (!transcriptOpen) return;
    if (!selectedCaption?.url) return;

    setTranscriptLoading(false);
    setTranscriptError(null);
    setTranscriptCues([]);

    const ac = new AbortController();
    (async () => {
      try {
        setTranscriptLoading(true);
        const res = await fetch(selectedCaption.url, {
          signal: ac.signal,
          headers: { accept: "text/vtt,text/plain,*/*" },
        });
        if (!res.ok) throw new Error(`Transcript failed: ${res.status}`);
        const text = await res.text();
        setTranscriptCues(parseVttCues(text));
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        const msg = (e as Error).message || "Failed to load transcript";
        setTranscriptError(msg);
        toast({ variant: "error", title: "Transcript failed.", description: msg });
      } finally {
        setTranscriptLoading(false);
      }
    })();

    return () => ac.abort();
  }, [selectedCaption?.url, toast, transcriptOpen, transcriptReloadToken]);

  const filteredTranscriptCues = useMemo(() => {
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return transcriptCues;
    return transcriptCues.filter((c) => c.text.toLowerCase().includes(q));
  }, [transcriptCues, transcriptQuery]);

  const activeTranscriptCueIndex = useMemo(() => {
    if (transcriptCues.length === 0) return null;
    if (!Number.isFinite(playbackSeconds) || playbackSeconds < 0) return null;
    for (let i = 0; i < transcriptCues.length; i += 1) {
      const cue = transcriptCues[i];
      if (playbackSeconds + 0.0001 >= cue.startSeconds && playbackSeconds < cue.endSeconds) {
        return i;
      }
    }
    return null;
  }, [playbackSeconds, transcriptCues]);

  const activeTranscriptCueStart = useMemo(() => {
    if (activeTranscriptCueIndex === null) return null;
    return transcriptCues[activeTranscriptCueIndex]?.startSeconds ?? null;
  }, [activeTranscriptCueIndex, transcriptCues]);

  const transcriptMatchIndices = useMemo(() => {
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return [];
    const out: number[] = [];
    for (let i = 0; i < transcriptCues.length; i += 1) {
      const cue = transcriptCues[i];
      if (cue && cue.text.toLowerCase().includes(q)) out.push(i);
    }
    return out;
  }, [transcriptCues, transcriptQuery]);

  const onNextTranscriptMatch = useCallback(() => {
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return;
    if (transcriptMatchIndices.length === 0) return;

    const after = playbackSeconds + 0.0001;
    let target = transcriptMatchIndices[0] ?? null;
    for (const idx of transcriptMatchIndices) {
      const cue = transcriptCues[idx];
      if (cue && cue.startSeconds > after) {
        target = idx;
        break;
      }
    }
    if (target === null) return;

    const cue = transcriptCues[target];
    if (!cue) return;
    onJumpToChapter(cue.startSeconds);
  }, [onJumpToChapter, playbackSeconds, transcriptCues, transcriptMatchIndices, transcriptQuery]);

  const buildTranscriptExportText = useCallback(
    (includeTimestamps: boolean) => {
      const q = transcriptQuery.trim().toLowerCase();
      const cues = q
        ? transcriptMatchIndices.map((idx) => transcriptCues[idx]).filter(Boolean)
        : transcriptCues;
      const lines = cues.map((cue) => {
        const text = cue.text.trim();
        if (!text) return null;
        return includeTimestamps ? `${formatSeconds(cue.startSeconds)} ${text}` : text;
      });
      return lines.filter(Boolean).join("\n");
    },
    [transcriptCues, transcriptMatchIndices, transcriptQuery],
  );

  const onCopyTranscript = useCallback(
    async (includeTimestamps: boolean) => {
      const q = transcriptQuery.trim();
      const text = buildTranscriptExportText(includeTimestamps);
      if (!text.trim()) {
        toast({ variant: "info", title: q ? "No transcript matches." : "No transcript lines." });
        return;
      }

      try {
        await navigator.clipboard.writeText(text);
        toast({
          variant: "success",
          title: q ? "Transcript matches copied." : "Transcript copied.",
        });
      } catch {
        toast({
          variant: "error",
          title: "Clipboard blocked.",
          description: "Try downloading instead.",
        });
      }
    },
    [buildTranscriptExportText, toast, transcriptQuery],
  );

  const onDownloadTranscript = useCallback(
    (includeTimestamps: boolean) => {
      const q = transcriptQuery.trim();
      const text = buildTranscriptExportText(includeTimestamps);
      if (!text.trim()) {
        toast({ variant: "info", title: q ? "No transcript matches." : "No transcript lines." });
        return;
      }

      const suffix = q ? "-matches" : "";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
      a.download = `transcript-${videoId}${suffix}${includeTimestamps ? "-t" : ""}.txt`;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      queueMicrotask(() => URL.revokeObjectURL(a.href));
      toast({ variant: "success", title: "Transcript downloaded." });
    },
    [buildTranscriptExportText, toast, transcriptQuery, videoId],
  );

  const nextVideoPath = useMemo(() => {
    if (!nextVideo) return null;
    const base = `/watch/${encodeURIComponent(nextVideo.videoId)}`;
    if (queueNextItem && nextVideo.videoId === queueNextItem.videoId) return base;
    if (!groupContextQuery || !contextNextVideo) return base;
    if (nextVideo.videoId !== contextNextVideo.videoId) return base;
    return `${base}?${groupContextQuery}`;
  }, [contextNextVideo, groupContextQuery, nextVideo, queueNextItem]);

  const prevVideoPath = useMemo(() => {
    if (!prevVideo) return null;
    const base = `/watch/${encodeURIComponent(prevVideo.videoId)}`;
    if (queuePrevItem && prevVideo.videoId === queuePrevItem.videoId) return base;
    if (!groupContextQuery || !contextPrevVideo) return base;
    if (prevVideo.videoId !== contextPrevVideo.videoId) return base;
    return `${base}?${groupContextQuery}`;
  }, [contextPrevVideo, groupContextQuery, prevVideo, queuePrevItem]);

  useEffect(() => {
    setUpNextVisible(false);
    setUpNextCountdownSeconds(null);
  }, [videoId]);

  useEffect(() => {
    try {
      localStorage.setItem(CAPTIONS_ENABLED_STORAGE_KEY, captionsEnabled ? "1" : "0");
    } catch {
      // ignore storage failures
    }
  }, [captionsEnabled]);

  useEffect(() => {
    if (!captionsEnabled) setCaptionStyleOpen(false);
  }, [captionsEnabled]);

  useEffect(() => {
    try {
      if (!captionLang) {
        localStorage.removeItem(CAPTION_LANG_STORAGE_KEY);
        return;
      }
      localStorage.setItem(CAPTION_LANG_STORAGE_KEY, captionLang);
    } catch {
      // ignore storage failures
    }
  }, [captionLang]);

  useEffect(() => {
    try {
      localStorage.setItem(CAPTION_STYLE_FONT_SCALE_STORAGE_KEY, String(captionFontScale));
    } catch {
      // ignore storage failures
    }
  }, [captionFontScale]);

  useEffect(() => {
    try {
      localStorage.setItem(CAPTION_STYLE_BG_OPACITY_STORAGE_KEY, String(captionBgOpacity));
    } catch {
      // ignore storage failures
    }
  }, [captionBgOpacity]);

  useEffect(() => {
    setTranscriptOpen(false);
    setTranscriptQuery("");
    setTranscriptCues([]);
    setTranscriptError(null);
    setTranscriptLoading(false);
    playbackSecondsLastRef.current = 0;
    setPlaybackSeconds(0);
  }, [videoId]);

  useEffect(() => {
    setCaptionTracks([]);

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/captions`), {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });

        if (res.status === 404) {
          setCaptionTracks([]);
          return;
        }

        if (!res.ok) throw new Error(`Captions failed: ${res.status}`);

        const data = (await res.json()) as unknown;
        const items = extractCaptionTracks(data);
        setCaptionTracks(items);

        if (items.length > 0) {
          setCaptionLang((prev) => {
            if (prev && items.some((t) => t.lang === prev)) return prev;
            return items[0]?.lang ?? null;
          });
        }
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          const msg = (e as Error).message || "Failed to load captions";
          toast({ variant: "error", title: "Captions failed.", description: msg });
        }
      }
    })();

    return () => ac.abort();
  }, [toast, videoId]);

  useEffect(() => {
    setStoryboard(null);

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(
          apiPath(`/v1/videos/${encodeURIComponent(videoId)}/storyboard`),
          { signal: ac.signal, headers: { accept: "application/json" } },
        );

        if (res.status === 404) return;
        if (!res.ok) return;

        const data = (await res.json()) as unknown;
        setStoryboard(extractStoryboard(data));
      } catch {
        // ignore; storyboard is optional
      }
    })();

    return () => ac.abort();
  }, [videoId]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    const lang = selectedCaption?.lang ?? null;

    const apply = () => {
      const list = el.textTracks;
      for (let i = 0; i < list.length; i += 1) {
        const track = list[i];
        if (!track) continue;
        if (!captionsEnabled || !lang) {
          track.mode = "disabled";
          continue;
        }
        track.mode = track.language === lang ? "showing" : "disabled";
      }
    };

    apply();
    const t = window.setTimeout(apply, 250);
    return () => window.clearTimeout(t);
  }, [captionsEnabled, playback?.url, selectedCaption?.lang, videoEpoch, videoId, videoRef]);

  useEffect(() => {
    viewRecordedRef.current = false;
  }, [videoId]);

  useEffect(() => {
    const stored = getStoredAuthToken();
    if (!stored) return;
    setToken(stored);
  }, []);

  useEffect(() => {
    viewerIdRef.current = getOrCreateViewerId();
  }, []);

  useEffect(() => {
    if (!authHeader) {
      setIsAdmin(false);
      return;
    }

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath("/v1/auth/me"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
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
  }, [authHeader]);

  useEffect(() => {
    if (!authHeader) {
      myGroupsFetchedRef.current = false;
      setMyGroups([]);
      setMyGroupsError(null);
      setMyGroupsLoading(false);
      return;
    }

    if (!saveOpen) return;
    if (myGroupsFetchedRef.current) return;
    myGroupsFetchedRef.current = true;

    const ac = new AbortController();
    (async () => {
      try {
        setMyGroupsError(null);
        setMyGroupsLoading(true);
        const res = await fetch(apiPath("/v1/me/groups?limit=100"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          return;
        }

        if (!res.ok) {
          myGroupsFetchedRef.current = false;
          setMyGroupsError(`Groups failed: ${res.status}`);
          return;
        }

        const data = (await res.json()) as unknown;
        setMyGroups(extractGroupItems(data));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          myGroupsFetchedRef.current = false;
          setMyGroupsError((e as Error).message || "Failed to load groups");
        }
      } finally {
        setMyGroupsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, saveOpen]);

  useEffect(() => {
    setVideoGroupIds([]);
    setVideoGroupNamesById({});
    setVideoGroupsForbidden(false);
    setVideoGroupsLoading(false);
    setGroupEditBlocked(false);
    setGroupBusyById({});

    if (!authHeader) return;

    const ac = new AbortController();
    (async () => {
      try {
        setVideoGroupsLoading(true);
        const res = await fetch(
          apiPath(`/v1/me/videos/${encodeURIComponent(videoId)}/groups`),
          {
            signal: ac.signal,
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );

        if (res.status === 401) {
          clearStoredAuthToken();
          setToken(null);
          return;
        }

        if (res.status === 403) {
          setVideoGroupsForbidden(true);
          return;
        }

        if (res.status === 404) {
          setVideoGroupsForbidden(true);
          return;
        }

        if (!res.ok) return;
        const data = (await res.json()) as unknown;
        const extracted = extractVideoGroupMap(data);
        setVideoGroupIds(extracted.ids);
        setVideoGroupNamesById(extracted.namesById);
      } catch {
        // ignore
      } finally {
        setVideoGroupsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, videoId]);

  useEffect(() => {
    setContextError(null);
    setContextGroupName(null);
    setContextVideos([]);
    setContextLoading(false);

    if (!normalizedGroupId) return;

    const ac = new AbortController();
    (async () => {
      setContextLoading(true);
      try {
        let res: Response | null = null;

        if (authHeader) {
          const ownerRes = await fetch(
            apiPath(`/v1/me/groups/${encodeURIComponent(normalizedGroupId)}/videos?limit=100`),
            {
              signal: ac.signal,
              headers: { accept: "application/json", Authorization: authHeader },
            },
          );

          if (ownerRes.status === 401) {
            clearStoredAuthToken();
            setToken(null);
          } else if (ownerRes.ok) {
            res = ownerRes;
          }
        }

        if (!res) {
          res = await fetch(
            apiPath(`/v1/groups/${encodeURIComponent(normalizedGroupId)}?limit=100`),
            {
              signal: ac.signal,
              headers: { accept: "application/json" },
            },
          );
        }

        if (!res.ok) throw new Error(`Group context failed: ${res.status}`);

        const data = (await res.json()) as unknown;
        if (data && typeof data === "object") {
          const raw = data as Record<string, unknown>;
          const name =
            typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null;
          setContextGroupName(name);
        }
        const items = safeVideoItems(data);
        setContextVideos(groupShuffleSeed === null ? items : shuffleWithSeed(items, groupShuffleSeed));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setContextError((e as Error).message || "Failed to load group context");
        }
      } finally {
        setContextLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, groupShuffleSeed, normalizedGroupId]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PLAYBACK_RATE_STORAGE_KEY);
      const n = raw == null ? NaN : Number(raw);
      if (Number.isFinite(n) && PLAYBACK_RATES.includes(n as (typeof PLAYBACK_RATES)[number])) {
        setPlaybackRate(n);
      }
    } catch {
      // ignore storage failures
    } finally {
      playbackRateHydratedRef.current = true;
    }
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (!Number.isFinite(playbackRate) || playbackRate <= 0) return;
    el.playbackRate = playbackRate;
  }, [playback?.url, playbackRate, videoEpoch, videoRef]);

  useEffect(() => {
    if (!playbackRateHydratedRef.current) return;
    if (!Number.isFinite(playbackRate) || playbackRate <= 0) return;
    try {
      localStorage.setItem(PLAYBACK_RATE_STORAGE_KEY, String(playbackRate));
    } catch {
      // ignore storage failures
    }
  }, [playbackRate]);

  const refreshPlaybackUrl = useCallback(async () => {
    if (refreshPlaybackInFlightRef.current) return refreshPlaybackInFlightRef.current;

    const p = (async () => {
      setPlaybackRefreshBusy(true);
      const res = await fetch(
        apiPath(`/v1/videos/${encodeURIComponent(videoId)}/playback-url`),
        {
          headers: { accept: "application/json" },
        },
      );
      if (!res.ok) throw new Error(`Playback URL failed: ${res.status}`);
      const data = (await res.json()) as PlaybackUrlResponse;
      setPlayback(data);
    })();

    refreshPlaybackInFlightRef.current = p.finally(() => {
      refreshPlaybackInFlightRef.current = null;
      setPlaybackRefreshBusy(false);
    });

    return refreshPlaybackInFlightRef.current;
  }, [videoId]);

  useEffect(() => {
    const ac = new AbortController();
    (async () => {
      try {
        setLoading(true);
        setError(null);

        const fetchVideo = async (authorization?: string | null) =>
          fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}`), {
            signal: ac.signal,
            headers: {
              accept: "application/json",
              ...(authorization ? { Authorization: authorization } : {}),
            },
          });

        let videoRes = await fetchVideo(authHeader);
        if ((videoRes.status === 401 || videoRes.status === 403) && authHeader) {
          clearStoredAuthToken();
          setToken(null);
          videoRes = await fetchVideo(null);
        }

        const playbackRes = await fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/playback-url`), {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });

        if (!videoRes.ok) throw new Error(`Video load failed: ${videoRes.status}`);
        if (!playbackRes.ok) throw new Error(`Playback URL failed: ${playbackRes.status}`);

        setVideo((await videoRes.json()) as Video);
        setPlayback((await playbackRes.json()) as PlaybackUrlResponse);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load video");
        }
      } finally {
        setLoading(false);
      }
    })();
    return () => ac.abort();
  }, [authHeader, videoId]);

  const fetchResume = useCallback(async () => {
    if (!authHeader) return;
    try {
      const res = await fetch(
        apiPath(`/v1/me/continue-watching?limit=200`),
        {
          headers: { accept: "application/json", Authorization: authHeader },
        },
      );
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as ContinueWatchingResponse;
      const items = Array.isArray(data.items) ? data.items : [];
      const match = items.find((it) => it?.videoId === videoId) ?? null;
      const positionSeconds = match?.positionSeconds;
      if (typeof positionSeconds === "number" && Number.isFinite(positionSeconds) && positionSeconds > 0) {
        setResumeAt(positionSeconds);
        return;
      }
      setResumeAt(null);
    } catch {
      // ignore
    }
  }, [authHeader, videoId]);

  const fetchWatchLater = useCallback(async () => {
    if (!authHeader) return;
    try {
      const res = await fetch(apiPath("/v1/me/watch-later?limit=200"), {
        headers: { accept: "application/json", Authorization: authHeader },
      });
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        setWatchLater(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as WatchLaterListResponse;
      const items = Array.isArray(data.items) ? data.items : [];
      setWatchLater(items.some((it) => it?.videoId === videoId));
    } catch {
      // ignore
    }
  }, [authHeader, videoId]);

  useEffect(() => {
    resumeAppliedRef.current = false;
    setResumeAt(null);
    setWatchLater(null);
    if (!authHeader) return;
    fetchResume().catch(() => {
      // ignore
    });
    fetchWatchLater().catch(() => {
      // ignore
    });
  }, [authHeader, fetchResume, fetchWatchLater, videoId]);

  const sendProgress = useCallback(
    async (positionSeconds: number, durationSeconds: number) => {
      if (!authHeader) return;
      if (!Number.isFinite(positionSeconds) || !Number.isFinite(durationSeconds)) return;
      const pos = Math.max(0, Math.floor(positionSeconds));
      const dur = Math.max(1, Math.floor(durationSeconds));

      try {
        const res = await fetch(
          apiPath(`/v1/me/watch-progress/${encodeURIComponent(videoId)}`),
          {
            method: "PUT",
            headers: {
              "content-type": "application/json",
              accept: "application/json",
              Authorization: authHeader,
            },
            body: JSON.stringify({ positionSeconds: pos, durationSeconds: dur }),
          },
        );
        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          return;
        }
        if (!res.ok) return;

        lastProgressSentAtRef.current = Date.now();
        lastProgressSentPosRef.current = pos;
      } catch {
        // ignore
      }
    },
    [authHeader, videoId],
  );

  useEffect(() => {
    if (!authHeader) return;
    const interval = window.setInterval(() => {
      const el = videoRef.current;
      if (!el) return;
      if (!Number.isFinite(el.duration) || el.duration <= 0) return;
      if (!Number.isFinite(el.currentTime)) return;

      const now = Date.now();
      if (now - lastProgressSentAtRef.current < 9_000) return;
      const pos = el.currentTime;
      if (Math.abs(pos - lastProgressSentPosRef.current) < 1) return;
      void sendProgress(pos, el.duration);
    }, 10_000);
    return () => window.clearInterval(interval);
  }, [authHeader, sendProgress, videoRef]);

  const flushProgress = useCallback(() => {
    if (!authHeader) return;
    const el = videoRef.current;
    if (!el) return;
    if (!Number.isFinite(el.duration) || el.duration <= 0) return;
    if (!Number.isFinite(el.currentTime)) return;

    const now = Date.now();
    const pos = el.currentTime;
    if (
      now - lastProgressSentAtRef.current < 3_000 &&
      Math.abs(pos - lastProgressSentPosRef.current) < 1
    ) {
      return;
    }
    void sendProgress(pos, el.duration);
  }, [authHeader, sendProgress, videoRef]);

  useEffect(() => {
    if (!authHeader) return;

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushProgress();
    };
    const onPageHide = () => flushProgress();

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [authHeader, flushProgress, videoRef]);

  const attemptAutoplay = useCallback(async () => {
    const el = videoRef.current;
    if (!el) return;
    if (userPausedRef.current) return;

    try {
      el.muted = false;
      await el.play();
      setAutoplay("playing");
      return;
    } catch (e) {
      const name = (e as Error).name || "";
      if (name !== "NotAllowedError") {
        setAutoplay("blocked");
        return;
      }
    }

    try {
      el.muted = true;
      await el.play();
      setAutoplay("muted");
    } catch {
      setAutoplay("blocked");
    }
  }, [videoRef]);

  useEffect(() => {
    setAutoplay("idle");
    userPausedRef.current = false;
    if (!playback?.url) return;
    void attemptAutoplay();
  }, [attemptAutoplay, playback?.url, videoEpoch, videoRef]);

  const onLoadedMetadata = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;

    if (resumeAppliedRef.current) return;

    if (startAtSeconds !== null) {
      const safe = Math.max(0, Math.min(startAtSeconds, Math.max(0, el.duration - 2)));
      if (Number.isFinite(safe) && safe > 0) {
        el.currentTime = safe;
        toast({ variant: "info", title: `Starting at ${formatSeconds(safe)}.` });
      }
      resumeAppliedRef.current = true;
      return;
    }

    if (resumeAt && resumeAt > 0) {
      const safe = Math.max(0, Math.min(resumeAt, Math.max(0, el.duration - 2)));
      if (Number.isFinite(safe) && safe > 0) {
        el.currentTime = safe;
        toast({ variant: "info", title: `Resumed at ${formatSeconds(safe)}.` });
      }
      resumeAppliedRef.current = true;
    }
  }, [resumeAt, startAtSeconds, toast, videoRef]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (endAtSeconds === null) return;

    let reached = false;

    const onTimeUpdate = () => {
      if (!Number.isFinite(el.currentTime)) return;
      const duration = Number.isFinite(el.duration) ? el.duration : null;

      const safeEnd = endAtSeconds;
      if (safeEnd <= 0) return;
      if (duration !== null && safeEnd > duration) return;

      if (el.currentTime < safeEnd - 0.5) {
        reached = false;
        return;
      }

      if (reached) return;
      reached = true;
      el.pause();
    };

    el.addEventListener("timeupdate", onTimeUpdate);
    return () => el.removeEventListener("timeupdate", onTimeUpdate);
  }, [endAtSeconds, playback?.url, videoEpoch, videoId, videoRef]);

  const recordView = useCallback(async () => {
    if (viewRecordedRef.current) return;
    viewRecordedRef.current = true;

    const viewerId = viewerIdRef.current ?? getOrCreateViewerId();
    viewerIdRef.current = viewerId;

    const headers: Record<string, string> = { accept: "application/json" };
    if (viewerId) headers["x-viewer-id"] = viewerId;
    if (authHeader) headers.Authorization = authHeader;

    try {
      const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/views`), {
        method: "POST",
        headers,
      });
      if (!res.ok) return;

      const data = (await res.json().catch(() => null)) as unknown;
      if (!data || typeof data !== "object") return;
      const raw = data as Record<string, unknown>;

      const next = typeof raw.viewCount === "number" ? raw.viewCount : Number(raw.viewCount);
      if (!Number.isFinite(next) || next < 0) return;
      setVideo((prev) => (prev ? { ...prev, viewCount: Math.floor(next) } : prev));
    } catch {
      // ignore
    }
  }, [authHeader, videoId]);

  const onPlay = useCallback(() => {
    setAutoplay((prev) => (prev === "idle" ? "playing" : prev));
    setUpNextVisible(false);
    setUpNextCountdownSeconds(null);
    recordView().catch(() => {
      // ignore
    });
  }, [recordView]);

  const onPause = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.ended) return;
    userPausedRef.current = true;
    flushProgress();
  }, [flushProgress, videoRef]);

  const onEnded = useCallback(() => {
    const el = videoRef.current;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    void sendProgress(el.duration, el.duration);

    if (queueCurrentItem && getQueueAutoAddWatched()) {
      recordQueueWatchHistory({
        videoId,
        title: normalizeQueueTitle(queueCurrentItem),
        thumbnailUrl: queueCurrentItem.thumbnailUrl ?? null,
      });
    }

    if (sleepTimer.mode === "end" && sleepTimer.videoId === videoId) {
      clearSleepTimer();
      setUpNextVisible(false);
      setUpNextCountdownSeconds(null);
      return;
    }

    if (!nextVideo) return;
    setUpNextVisible(true);
    setUpNextCountdownSeconds(autoplayNextEnabled ? 5 : null);
  }, [
    autoplayNextEnabled,
    clearSleepTimer,
    nextVideo,
    queueCurrentItem,
    sendProgress,
    sleepTimer,
    videoId,
    videoRef,
  ]);

  useEffect(() => {
    if (!upNextVisible) return;
    if (!nextVideo) return;
    if (!autoplayNextEnabled) return;
    if (upNextCountdownSeconds === null) return;
    if (upNextCountdownSeconds <= 0) return;

    const t = window.setTimeout(() => {
      setUpNextCountdownSeconds((prev) =>
        prev === null ? prev : Math.max(0, prev - 1),
      );
    }, 1000);

    return () => window.clearTimeout(t);
  }, [autoplayNextEnabled, nextVideo, upNextCountdownSeconds, upNextVisible]);

  useEffect(() => {
    if (!upNextVisible) return;
    if (!nextVideo) return;
    if (!autoplayNextEnabled) return;
    if (upNextCountdownSeconds !== 0) return;
    if (!nextVideoPath) return;

    setUpNextVisible(false);
    setUpNextCountdownSeconds(null);

    if (nextVideo.videoId === videoId) {
      const el = videoRef.current;
      if (!el) return;
      el.currentTime = 0;
      userPausedRef.current = false;
      void attemptAutoplay();
      return;
    }

    router.push(nextVideoPath);
  }, [
    autoplayNextEnabled,
    nextVideo,
    nextVideoPath,
    attemptAutoplay,
    router,
    upNextCountdownSeconds,
    upNextVisible,
    videoId,
    videoRef,
  ]);

  useEffect(() => {
    if (!upNextVisible) return;
    if (autoplayNextEnabled) return;
    if (upNextCountdownSeconds === null) return;
    setUpNextCountdownSeconds(null);
  }, [autoplayNextEnabled, upNextCountdownSeconds, upNextVisible]);

  const playNextNow = useCallback(() => {
    if (!nextVideo) return;
    if (!nextVideoPath) return;
    setUpNextVisible(false);
    setUpNextCountdownSeconds(null);

    if (nextVideo.videoId === videoId) {
      const el = videoRef.current;
      if (!el) return;
      el.currentTime = 0;
      userPausedRef.current = false;
      void attemptAutoplay();
      return;
    }

    router.push(nextVideoPath);
  }, [attemptAutoplay, nextVideo, nextVideoPath, router, videoId, videoRef]);

  const goPrev = useCallback(() => {
    if (!prevVideoPath) return;
    router.push(prevVideoPath);
  }, [prevVideoPath, router]);

  const goNext = useCallback(() => {
    if (!nextVideoPath) return;
    router.push(nextVideoPath);
  }, [nextVideoPath, router]);

  const cancelUpNext = useCallback(() => {
    setUpNextCountdownSeconds(null);
  }, []);

  const onCreateGroup = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref(watchPath));
      return;
    }

    const name = createGroupName.trim();
    if (!name) {
      toast({ variant: "error", title: "Playlist name is required." });
      return;
    }
    if (name.length > 200) {
      toast({ variant: "error", title: "Playlist name is too long." });
      return;
    }

    setCreateGroupBusy(true);
    try {
      const res = await fetch(apiPath("/v1/me/groups"), {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ name, visibility: createGroupVisibility }),
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref(watchPath));
        router.refresh();
        return;
      }

      if (!res.ok) throw new Error(`Create failed: ${res.status}`);

      const created = (await res.json().catch(() => null)) as
        | { groupId?: unknown; name?: unknown }
        | null;
      const groupId =
        created && typeof created.groupId === "string" ? created.groupId : null;
      const groupName =
        created && typeof created.name === "string" && created.name.trim()
          ? created.name.trim()
          : name;
      if (!groupId) throw new Error("Create failed: missing groupId");

      setMyGroups((prev) => [
        { groupId, name: groupName, visibility: createGroupVisibility },
        ...prev.filter((g) => g.groupId !== groupId),
      ]);
      setCreateGroupName("");
      setCreateGroupVisibility("private");

      setSaveRecentIds((prev) => {
        const next = [groupId, ...prev.filter((id) => id !== groupId)].slice(0, SAVE_RECENTS_MAX);
        queueMicrotask(() => writeSaveRecents(next));
        return next;
      });

      const prevIds = videoGroupIds;
      setVideoGroupIds((prev) => (prev.includes(groupId) ? prev : [...prev, groupId]));
      setGroupBusyById((prev) => ({ ...prev, [groupId]: true }));
      setGroupErrorById((prev) => {
        if (!prev[groupId]) return prev;
        const next = { ...prev };
        delete next[groupId];
        return next;
      });

      try {
        const addRes = await fetch(
          apiPath(
            `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(videoId)}`,
          ),
          {
            method: "PUT",
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );

        if (addRes.status === 401) {
          clearStoredAuthToken();
          setToken(null);
          setVideoGroupIds(prevIds);
          return;
        }

        if (addRes.status === 403 || addRes.status === 404) {
          setGroupEditBlocked(true);
          setVideoGroupIds(prevIds);
          toast({
            variant: "error",
            title: "Save blocked.",
            description:
              video?.status === "published"
                ? "Saving this video to playlists isn’t available yet."
                : "You can only save videos you can watch.",
          });
          return;
        }

        if (!addRes.ok) throw new Error(`Save failed: ${addRes.status}`);

        toast({ variant: "success", title: "Saved to playlist." });
      } catch (e) {
        setVideoGroupIds(prevIds);
        setGroupErrorById((prev) => ({
          ...prev,
          [groupId]: (e as Error).message || "Request failed",
        }));
        toast({
          variant: "error",
          title: "Save failed.",
          description: (e as Error).message || "Request failed",
        });
      } finally {
        setGroupBusyById((prev) => {
          const next = { ...prev };
          delete next[groupId];
          return next;
        });
      }
    } catch (e) {
      toast({
        variant: "error",
        title: "Create playlist failed.",
        description: (e as Error).message || "Request failed",
      });
    } finally {
      setCreateGroupBusy(false);
    }
  }, [authHeader, createGroupName, createGroupVisibility, router, toast, video?.status, videoGroupIds, videoId, watchPath]);

  const toggleGroupMembership = useCallback(
    async (groupId: string, checked: boolean) => {
      if (!authHeader) return;
      if (videoGroupsForbidden) return;
      if (groupEditBlocked) return;
      if (groupBusyById[groupId]) return;

      setGroupErrorById((prev) => {
        if (!prev[groupId]) return prev;
        const next = { ...prev };
        delete next[groupId];
        return next;
      });

      const prevIds = videoGroupIds;
      const nextIds = checked
        ? prevIds.includes(groupId)
          ? prevIds
          : [...prevIds, groupId]
        : prevIds.filter((id) => id !== groupId);

      setVideoGroupIds(nextIds);
      setGroupBusyById((prev) => ({ ...prev, [groupId]: true }));

      try {
        const res = await fetch(
          apiPath(
            `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(videoId)}`,
          ),
          {
            method: checked ? "PUT" : "DELETE",
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );

        if (res.status === 401) {
          clearStoredAuthToken();
          setToken(null);
          setVideoGroupIds(prevIds);
          return;
        }

        if (res.status === 403) {
          setGroupEditBlocked(true);
          setVideoGroupIds(prevIds);
          toast({
            variant: "error",
            title: "Group update blocked.",
            description:
              video?.status === "published"
                ? "Saving this video to playlists isn’t available yet."
                : "You can only edit group membership for videos you uploaded.",
          });
          return;
        }

        if (!res.ok) throw new Error(`Request failed: ${res.status}`);

        toast({
          variant: checked ? "success" : "info",
          title: checked ? "Saved to playlist." : "Removed from playlist.",
        });

        setSaveRecentIds((prev) => {
          const next = [groupId, ...prev.filter((id) => id !== groupId)].slice(0, SAVE_RECENTS_MAX);
          queueMicrotask(() => writeSaveRecents(next));
          return next;
        });
      } catch (e) {
        setVideoGroupIds(prevIds);
        setGroupErrorById((prev) => ({
          ...prev,
          [groupId]: (e as Error).message || "Action failed",
        }));
        toast({
          variant: "error",
          title: "Playlist update failed.",
          description: (e as Error).message || "Action failed",
        });
      } finally {
        setGroupBusyById((prev) => {
          const next = { ...prev };
          delete next[groupId];
          return next;
        });
      }
    },
    [
      authHeader,
      groupBusyById,
      groupEditBlocked,
      toast,
      video?.status,
      videoGroupIds,
      videoGroupsForbidden,
      videoId,
    ],
  );

  const toggleWatchLater = useCallback(async () => {
    if (!authHeader) return;
    if (watchLaterBusy) return;

    const next = !(watchLater === true);
    setWatchLaterBusy(true);

    try {
      const res = await fetch(apiPath(`/v1/me/watch-later/${encodeURIComponent(videoId)}`), {
        method: next ? "PUT" : "DELETE",
        headers: { accept: "application/json", Authorization: authHeader },
      });
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        setWatchLater(null);
        return;
      }
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      setWatchLater(next);
      toast({
        variant: next ? "success" : "info",
        title: next ? "Added to Watch Later." : "Removed from Watch Later.",
      });
    } catch (e) {
      toast({
        variant: "error",
        title: "Watch Later failed.",
        description: (e as Error).message || "Action failed",
      });
    } finally {
      setWatchLaterBusy(false);
    }
  }, [authHeader, toast, videoId, watchLater, watchLaterBusy]);

  const toggleLike = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref(watchPath));
      return;
    }
    if (!video) return;
    if (likeBusy) return;

    const prevLiked = video.likedByMe === true;
    const nextLiked = !prevLiked;
    const prevCountRaw = video.likeCount;
    const prevCount = typeof prevCountRaw === "number" ? prevCountRaw : Number(prevCountRaw);
    const baseCount = Number.isFinite(prevCount) && prevCount >= 0 ? Math.floor(prevCount) : 0;
    const nextCount = Math.max(0, baseCount + (nextLiked ? 1 : -1));

    setLikeBusy(true);
    setVideo((prev) => (prev ? { ...prev, likedByMe: nextLiked, likeCount: nextCount } : prev));

    try {
      const res = await fetch(apiPath(`/v1/me/likes/${encodeURIComponent(videoId)}`), {
        method: nextLiked ? "PUT" : "DELETE",
        headers: { accept: "application/json", Authorization: authHeader },
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        throw new Error("UNAUTHORIZED");
      }

      if (res.status === 404) throw new Error("NOT_FOUND");
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);

      toast({
        variant: nextLiked ? "success" : "info",
        title: nextLiked ? "Liked." : "Unliked.",
      });
    } catch (e) {
      setVideo((prev) =>
        prev ? { ...prev, likedByMe: prevLiked, likeCount: baseCount } : prev,
      );
      toast({
        variant: "error",
        title:
          (e as Error).message === "UNAUTHORIZED" ? "Session expired." : "Like failed.",
        description:
          (e as Error).message === "NOT_FOUND" ? "This video isn’t available." : undefined,
      });
    } finally {
      setLikeBusy(false);
    }
  }, [authHeader, likeBusy, router, toast, video, videoId, watchPath]);

  const toggleDownload = useCallback(() => {
    if (!video) return;
    if (downloaded) {
      removeDownload(videoId);
      toast({ variant: "info", title: "Removed from Downloads." });
      return;
    }
    addDownload({
      videoId,
      title: video.title,
      thumbnailUrl: video.thumbnailUrl ?? null,
    });
    toast({ variant: "success", title: "Saved to Downloads." });
  }, [downloaded, toast, video, videoId]);

  const startOver = useCallback(() => {
    if (!authHeader) return;
    const el = videoRef.current;
    if (!el) return;
    if (!Number.isFinite(el.duration) || el.duration <= 0) return;

    el.currentTime = 0;
    setResumeAt(null);
    resumeAppliedRef.current = true;
    toast({ variant: "info", title: "Restarted from the beginning." });
    void sendProgress(0, el.duration);
  }, [authHeader, sendProgress, toast, videoRef]);

  const onAddToQueue = useCallback(() => {
    if (!video) return;
    addToQueue({ videoId, title: video.title });
    toast({ variant: "success", title: "Added to queue." });
  }, [toast, video, videoId]);

  const onPlayNext = useCallback(() => {
    if (!video) return;
    playNext({ videoId, title: video.title }, videoId);
    toast({ variant: "success", title: "Will play next." });
  }, [toast, video, videoId]);

  const shareHref = useMemo(() => {
    const params = new URLSearchParams();
    if (shareIncludeContext && normalizedGroupId) params.set("groupId", normalizedGroupId);

    if (shareVariant === "time") {
      params.set("t", String(Math.max(0, Math.floor(shareTimeSeconds))));
    } else if (shareVariant === "clip") {
      const start = Math.max(0, Math.floor(clipStartSeconds ?? 0));
      const end =
        clipEndSeconds != null && Number.isFinite(clipEndSeconds) ? Math.floor(clipEndSeconds) : null;
      params.set("t", String(start));
      if (end !== null && end > start) params.set("end", String(end));
    }

    const qs = params.toString();
    return qs ? `/watch/${encodeURIComponent(videoId)}?${qs}` : `/watch/${encodeURIComponent(videoId)}`;
  }, [
    clipEndSeconds,
    clipStartSeconds,
    normalizedGroupId,
    shareIncludeContext,
    shareTimeSeconds,
    shareVariant,
    videoId,
  ]);

  const shareUrl = useMemo(
    () => (typeof window !== "undefined" ? `${window.location.origin}${shareHref}` : shareHref),
    [shareHref],
  );

  const onCopyShareLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast({ variant: "success", title: "Link copied." });
    } catch {
      shareUrlInputRef.current?.focus();
      shareUrlInputRef.current?.select();
      toast({
        variant: "error",
        title: "Clipboard blocked.",
        description: "Copy the link from the text box.",
      });
    }
  }, [shareUrl, toast]);

  const embedUrl = useMemo(
    () =>
      typeof window !== "undefined"
        ? `${window.location.origin}/embed/${encodeURIComponent(videoId)}`
        : `/embed/${encodeURIComponent(videoId)}`,
    [videoId],
  );

  const embedSnippet = useMemo(
    () => `<iframe src="${embedUrl}" width="560" height="315" frameborder="0" allowfullscreen></iframe>`,
    [embedUrl],
  );

  const onCopyEmbedSnippet = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(embedSnippet);
      toast({ variant: "success", title: "Embed code copied." });
    } catch {
      toast({ variant: "error", title: "Clipboard blocked.", description: embedSnippet });
    }
  }, [embedSnippet, toast]);

  const shareQr = useMemo(() => {
    if (!shareSheetOpen) return null;
    if (!shareUrl) return null;
    if (shareUrl.length > 600) return null;
    return makeQrMatrix(shareUrl);
  }, [shareSheetOpen, shareUrl]);

  const shareQrSvg = useMemo(() => (shareQr ? qrMatrixToPath(shareQr, 4) : null), [shareQr]);

  const onCopyChapterLink = useCallback(
    async (seconds: number) => {
      const params = new URLSearchParams();
      if (normalizedGroupId) params.set("groupId", normalizedGroupId);
      params.set("t", String(Math.max(0, Math.floor(seconds))));

      const href = `/watch/${encodeURIComponent(videoId)}?${params.toString()}`;
      const url = typeof window !== "undefined" ? `${window.location.origin}${href}` : href;

      try {
        await navigator.clipboard.writeText(url);
        toast({ variant: "success", title: "Chapter link copied." });
      } catch {
        toast({
          variant: "error",
          title: "Clipboard blocked.",
          description: url,
        });
      }
    },
    [normalizedGroupId, toast, videoId],
  );

  const onCopyQueueLink = useCallback(async () => {
    if (queueItems.length === 0) {
      toast({ variant: "error", title: "Queue is empty." });
      return;
    }

    const limited = queueItems.slice(0, MAX_SHARE_ITEMS);
    const encodedIds = encodeQueueIds(limited);
    const href = `/queue?ids=${encodedIds}`;
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}${href}`
        : href;

    if (url.length > MAX_SHARE_URL_LENGTH) {
      toast({
        variant: "error",
        title: "Queue link too long.",
        description: `Try fewer items (max ${MAX_SHARE_ITEMS}).`,
      });
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
      toast({ variant: "success", title: "Queue link copied." });
    } catch {
      toast({ variant: "error", title: "Clipboard blocked.", description: url });
    }
  }, [queueItems, toast]);

  const onDownload = useCallback(async () => {
    if (downloadBusy) return;
    setDownloadBusy(true);

    let downloadUrl: string | null = null;
    try {
      const res = await fetch(
        apiPath(`/v1/videos/${encodeURIComponent(videoId)}/download-url`),
        {
          headers: {
            accept: "application/json",
            ...(authHeader ? { Authorization: authHeader } : {}),
          },
        },
      );

      if (res.status === 404) {
        toast({ variant: "error", title: "Download not available yet." });
        return;
      }

      if (!res.ok) throw new Error(`Request failed: ${res.status}`);

      const data = (await res.json()) as DownloadUrlResponse;
      const url = typeof data?.url === "string" ? data.url.trim() : "";
      if (!url) throw new Error("Missing download URL");
      downloadUrl = url;

      const a = document.createElement("a");
      a.href = url;
      a.download = "";
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();

      toast({ variant: "success", title: "Download started." });
    } catch (e) {
      const msg = (e as Error).message || "Action failed";
      toast({
        variant: "error",
        title: "Download failed.",
        description: downloadUrl ? `${msg}\n${downloadUrl}` : msg,
      });
    } finally {
      setDownloadBusy(false);
    }
  }, [authHeader, downloadBusy, toast, videoId]);

  const onTogglePiP = useCallback(async () => {
    const el = videoRef.current;
    if (!el) return;

    const doc = document as Document & {
      pictureInPictureEnabled?: boolean;
      pictureInPictureElement?: Element | null;
      exitPictureInPicture?: () => Promise<void>;
    };

    const enabled = Boolean(doc.pictureInPictureEnabled);
    const canRequest =
      typeof (
        el as HTMLVideoElement & { requestPictureInPicture?: () => Promise<void> }
      ).requestPictureInPicture === "function";

    if (!enabled || !canRequest) {
      toast({
        variant: "error",
        title: "Picture-in-Picture not available.",
        description: "Your browser doesn’t support PiP for this video.",
      });
      return;
    }

    try {
      if (doc.pictureInPictureElement) {
        await doc.exitPictureInPicture?.();
        return;
      }

      await (
        el as HTMLVideoElement & { requestPictureInPicture: () => Promise<void> }
      ).requestPictureInPicture();
    } catch (e) {
      toast({
        variant: "error",
        title: "PiP failed.",
        description: (e as Error).message || "PiP was blocked by the browser.",
      });
    }
  }, [toast, videoRef]);

  useEffect(() => {
    if (!video || !playback) return;

    setActive({
      videoId,
      watchPath,
      src: playback.url,
      authHeader,
      playbackExpiresAt: playback.expiresAt,
      autoplayNextEnabled,
      nextVideoPath,
      title: video.title,
      playbackRate,
      onPlaybackRateChange: setPlaybackRate,
      storyboard: storyboard ?? undefined,
      chapters,
      captionStyle: captionsEnabled
        ? { fontScale: captionFontScale, backgroundOpacity: captionBgOpacity }
        : undefined,
      tracks: captionTracks.map((t) => ({
        src: t.url,
        language: t.lang,
        label: t.label,
        kind: "subtitles",
        default: t.lang === (selectedCaption?.lang ?? ""),
      })),
      onLoadedMetadata,
      onPlay,
      onPause,
      onEnded,
      onRequestRetry: refreshPlaybackUrl,
    });
  }, [
    authHeader,
    autoplayNextEnabled,
    captionBgOpacity,
    captionFontScale,
    captionTracks,
    captionsEnabled,
    chapters,
    clearWatchHandlers,
    nextVideoPath,
    onEnded,
    onLoadedMetadata,
    onPause,
    onPlay,
    playback,
    playbackRate,
    refreshPlaybackUrl,
    selectedCaption?.lang,
    setActive,
    storyboard,
    video,
    videoId,
    watchPath,
  ]);

  useEffect(() => {
    return () => clearWatchHandlers();
  }, [clearWatchHandlers]);

  const onReportProblem = useCallback(async () => {
    const currentUrl =
      typeof window !== "undefined" ? window.location.href : sanitizeUrl(watchPath) ?? watchPath;

    const el = videoRef.current;
    const currentTime = Math.max(0, Number(el?.currentTime ?? 0));
    const duration = Number.isFinite(el?.duration) ? Math.max(0, Number(el?.duration ?? 0)) : null;

    const bundle = {
      type: "vedio.watch.report",
      createdAt: new Date().toISOString(),
      videoId,
      url: currentUrl,
      player: {
        currentTimeSeconds: currentTime,
        durationSeconds: duration,
        playbackRate,
        autoplayState: autoplay,
        pipActive,
        miniEnabled,
      },
      playback: {
        urlSanitized: sanitizeUrl(playback?.url),
        expiresAt: playback?.expiresAt ?? null,
        refreshBusy: playbackRefreshBusy,
      },
      settings: {
        autoplayNextEnabled,
        theatreMode: theatreEnabled,
        ambientMode: ambientEnabled,
        captionsEnabled,
        captionLang,
        captionFontScale,
        captionBgOpacity,
      },
      errors: {
        pageError: error,
      },
      auth: {
        signedIn: Boolean(authHeader),
      },
      env: {
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : null,
      },
    };

    const text = JSON.stringify(bundle, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      toast({ variant: "success", title: "Debug bundle copied." });
      setReportBundleText(null);
      setReportOpen(false);
    } catch {
      setReportBundleText(text);
      setReportOpen(true);
      toast({
        variant: "error",
        title: "Clipboard blocked.",
        description: "Copy the debug bundle from the text box instead.",
      });
    }
  }, [
    ambientEnabled,
    authHeader,
    autoplay,
    autoplayNextEnabled,
    captionBgOpacity,
    captionFontScale,
    captionLang,
    captionsEnabled,
    error,
    miniEnabled,
    pipActive,
    playback?.expiresAt,
    playback?.url,
    playbackRate,
    playbackRefreshBusy,
    theatreEnabled,
    toast,
    videoId,
    videoRef,
    watchPath,
  ]);

  useEffect(() => {
    if (!reportOpen) return;
    if (!reportBundleText) return;
    reportTextareaRef.current?.focus();
    reportTextareaRef.current?.select();
  }, [reportBundleText, reportOpen]);

  const restoreLastFocus = useCallback(() => {
    queueMicrotask(() => {
      const el = returnFocusRef.current;
      if (el && typeof el.focus === "function") {
        el.focus();
        return;
      }
      actionsButtonRef.current?.focus();
    });
  }, []);

  const openActionsSheet = useCallback(() => {
    if (typeof document !== "undefined") {
      returnFocusRef.current = document.activeElement as HTMLElement | null;
    }
    setActionsEditMode(false);
    setActionsQuery("");
    setActionsOpen(true);
  }, []);

  const closeActionsSheet = useCallback(() => {
    setActionsOpen(false);
    restoreLastFocus();
  }, [restoreLastFocus]);

  const openShareSheet = useCallback(() => {
    if (typeof document !== "undefined") {
      returnFocusRef.current = document.activeElement as HTMLElement | null;
    }
    setActionsOpen(false);
    setSaveOpen(false);
    const currentTime = Math.max(0, Math.floor(videoRef.current?.currentTime ?? 0));
    setShareTimeSeconds(currentTime);
    setClipStartSeconds(currentTime);
    setClipEndSeconds(null);
    setShareVariant("plain");
    setShareIncludeContext(false);
    setShareSheetOpen(true);
  }, [videoRef]);

  const openSaveDialog = useCallback(() => {
    if (typeof document !== "undefined") {
      returnFocusRef.current = document.activeElement as HTMLElement | null;
    }
    setActionsOpen(false);
    setShareSheetOpen(false);
    setSaveRecentIds(readSaveRecents());
    const stored = token ?? getStoredAuthToken();
    if (!stored) {
      router.push(loginHref(watchPath));
      return;
    }
    setToken(stored);
    setSaveOpen(true);
  }, [router, token, watchPath]);

  const openShortcutsDialog = useCallback(() => {
    if (typeof document !== "undefined") {
      returnFocusRef.current = document.activeElement as HTMLElement | null;
    }
    setActionsOpen(false);
    setShareSheetOpen(false);
    setShortcutsOpen(true);
  }, []);

  const closeShareSheet = useCallback(() => {
    setShareSheetOpen(false);
    restoreLastFocus();
  }, [restoreLastFocus]);

  const closeSaveDialog = useCallback(() => {
    setSaveOpen(false);
    restoreLastFocus();
  }, [restoreLastFocus]);

  const closeSleepTimerDialog = useCallback(() => {
    setSleepTimerOpen(false);
    restoreLastFocus();
  }, [restoreLastFocus]);

  const closeAbRepeatDialog = useCallback(() => {
    setAbRepeatOpen(false);
    restoreLastFocus();
  }, [restoreLastFocus]);

  const closeCaptionStyleDialog = useCallback(() => {
    setCaptionStyleOpen(false);
    restoreLastFocus();
  }, [restoreLastFocus]);

  const closeReportDialog = useCallback(() => {
    setReportOpen(false);
    setReportBundleText(null);
    restoreLastFocus();
  }, [restoreLastFocus]);

  useEffect(() => {
    if (
      !saveOpen &&
      !sleepTimerOpen &&
      !abRepeatOpen &&
      !captionStyleOpen &&
      !reportOpen &&
      !actionsOpen &&
      !shareSheetOpen &&
      !shortcutsOpen
    ) {
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();

      if (saveOpen) {
        closeSaveDialog();
        return;
      }

      if (sleepTimerOpen) {
        closeSleepTimerDialog();
        return;
      }

      if (abRepeatOpen) {
        closeAbRepeatDialog();
        return;
      }

      if (captionStyleOpen) {
        closeCaptionStyleDialog();
        return;
      }

      if (reportOpen) {
        closeReportDialog();
        return;
      }

      if (shortcutsOpen) {
        setShortcutsOpen(false);
        restoreLastFocus();
        return;
      }

      if (actionsOpen) {
        closeActionsSheet();
        return;
      }

      if (shareSheetOpen) {
        closeShareSheet();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    abRepeatOpen,
    actionsOpen,
    captionStyleOpen,
    closeAbRepeatDialog,
    closeActionsSheet,
    closeCaptionStyleDialog,
    closeReportDialog,
    closeSaveDialog,
    closeShareSheet,
    closeSleepTimerDialog,
    reportOpen,
    saveOpen,
    shareSheetOpen,
    shortcutsOpen,
    restoreLastFocus,
    sleepTimerOpen,
  ]);

  useEffect(() => {
    if (!shareSheetOpen) return;
    queueMicrotask(() => {
      shareUrlInputRef.current?.focus();
      shareUrlInputRef.current?.select();
    });
  }, [shareSheetOpen, shareUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "?" && !(e.shiftKey && e.code === "Slash")) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.repeat) return;

      const active = typeof document !== "undefined" ? document.activeElement : null;
      const tag = (active as HTMLElement | null)?.tagName?.toLowerCase?.() ?? "";
      const editable =
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        Boolean((active as HTMLElement | null)?.isContentEditable);
      if (editable) return;

      if (
        saveOpen ||
        sleepTimerOpen ||
        abRepeatOpen ||
        captionStyleOpen ||
        reportOpen ||
        shortcutsOpen
      ) {
        return;
      }

      e.preventDefault();
      openShortcutsDialog();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    abRepeatOpen,
    captionStyleOpen,
    openShortcutsDialog,
    reportOpen,
    saveOpen,
    shortcutsOpen,
    sleepTimerOpen,
  ]);

  const categoryOrder: WatchActionCategory[] = useMemo(
    () => ["Save", "Share", "Queue", "Playback", "Display", "Panels", "Help"],
    [],
  );

  const pinEligibleActionIds = useMemo(
    () =>
      new Set<string>([
        "watchLater",
        "like",
        "save",
        "share",
        "addToQueue",
        "playNext",
        "openQueue",
        "shortcuts",
        "chapters",
        "transcript",
      ]),
    [],
  );

  const defaultPinnedActionIds = useMemo(
    () => ["like", "save", "share", "watchLater"],
    [],
  );

  const normalizedPinnedActionIds = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();

    for (const id of pinnedActionIds) {
      if (!pinEligibleActionIds.has(id)) continue;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
      if (out.length >= MAX_PINNED_ACTIONS) break;
    }

    if (out.length === 0) return defaultPinnedActionIds.slice(0, MAX_PINNED_ACTIONS);
    return out;
  }, [defaultPinnedActionIds, pinEligibleActionIds, pinnedActionIds]);

  useEffect(() => {
    if (normalizedPinnedActionIds.join("|") === pinnedActionIds.join("|")) return;
    setPinnedActionIds(normalizedPinnedActionIds);
  }, [normalizedPinnedActionIds, pinnedActionIds]);

  const pinAction = useCallback(
    (id: string) => {
      if (!pinEligibleActionIds.has(id)) return;
      if (normalizedPinnedActionIds.includes(id)) return;
      if (normalizedPinnedActionIds.length >= MAX_PINNED_ACTIONS) {
        toast({
          variant: "info",
          title: "Too many pinned actions.",
          description: `You can pin up to ${MAX_PINNED_ACTIONS} actions. Unpin one to add another.`,
        });
        return;
      }
      setPinnedActionIds((prev) => [...prev.filter((it) => it !== id), id]);
    },
    [normalizedPinnedActionIds, pinEligibleActionIds, toast],
  );

  const unpinAction = useCallback((id: string) => {
    setPinnedActionIds((prev) => prev.filter((it) => it !== id));
  }, []);

  const movePinnedAction = useCallback((id: string, delta: -1 | 1) => {
    setPinnedActionIds((prev) => {
      const idx = prev.indexOf(id);
      if (idx < 0) return prev;
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const next = prev.slice();
      const tmp = next[idx];
      next[idx] = next[nextIdx];
      next[nextIdx] = tmp;
      return next;
    });
  }, []);

  const resetPinnedActions = useCallback(() => {
    setPinnedActionIds(defaultPinnedActionIds.slice(0, MAX_PINNED_ACTIONS));
    toast({ variant: "info", title: "Actions reset." });
  }, [defaultPinnedActionIds, toast]);

  useEffect(() => {
    if (!actionsOpen) return;
    queueMicrotask(() => actionsSearchRef.current?.focus());
  }, [actionsOpen]);

  const actions: WatchAction[] = useMemo(() => {
    const items: WatchAction[] = [];

    items.push({
      id: "watchLater",
      label: "Watch later",
      category: "Save",
      keywords: ["watch later", "later", "saved", "save"],
      pinEligible: true,
      disabled: Boolean(authHeader) ? watchLaterBusy : false,
      rightLabel: watchLater === true ? "On" : "Off",
      run: () => {
        setActionsOpen(false);
        if (!authHeader) {
          router.push(loginHref(watchPath));
          return;
        }
        void toggleWatchLater();
      },
    });

    items.push({
      id: "save",
      label: "Save",
      category: "Save",
      keywords: ["playlist", "group", "add to playlist", "save"],
      pinEligible: true,
      run: () => {
        setActionsOpen(false);
        if (!authHeader) {
          router.push(loginHref(watchPath));
          return;
        }
        openSaveDialog();
      },
    });

    items.push({
      id: "download",
      label: "Download file",
      category: "Save",
      keywords: ["download", "file", "offline"],
      pinEligible: false,
      disabled: downloadBusy,
      run: () => {
        setActionsOpen(false);
        void onDownload();
      },
    });

    items.push({
      id: "like",
      label: "Like",
      category: "Save",
      keywords: ["like", "heart", "favorite"],
      pinEligible: true,
      disabled: Boolean(authHeader) ? likeBusy : false,
      rightLabel: video?.likedByMe === true ? "On" : "Off",
      run: () => {
        setActionsOpen(false);
        if (!authHeader) {
          router.push(loginHref(watchPath));
          return;
        }
        void toggleLike();
      },
    });

    items.push({
      id: "share",
      label: "Share",
      category: "Share",
      keywords: ["share", "copy link", "link", "clip"],
      pinEligible: true,
      run: () => {
        setActionsOpen(false);
        openShareSheet();
      },
    });

    items.push({
      id: "addToQueue",
      label: "Add to queue",
      category: "Queue",
      keywords: ["queue", "up next", "later"],
      pinEligible: true,
      run: () => {
        setActionsOpen(false);
        onAddToQueue();
      },
    });

    items.push({
      id: "playNext",
      label: "Play next",
      category: "Queue",
      keywords: ["queue", "next", "up next"],
      pinEligible: true,
      run: () => {
        setActionsOpen(false);
        onPlayNext();
      },
    });

    items.push({
      id: "openQueue",
      label: "Open queue",
      category: "Queue",
      keywords: ["queue", "up next"],
      pinEligible: true,
      run: () => {
        setActionsOpen(false);
        router.push("/queue");
      },
    });

    items.push({
      id: "refreshLink",
      label: "Refresh link",
      category: "Playback",
      keywords: ["refresh", "link", "expires"],
      pinEligible: false,
      disabled: playbackRefreshBusy,
      run: () => {
        setActionsOpen(false);
        refreshPlaybackUrl().catch((e) =>
          toast({
            variant: "error",
            title: "Refresh failed.",
            description: String(e),
          }),
        );
      },
    });

    items.push({
      id: "startOver",
      label: "Start over",
      category: "Playback",
      keywords: ["restart", "start", "over"],
      pinEligible: false,
      run: () => {
        setActionsOpen(false);
        startOver();
      },
    });

    items.push({
      id: "theatre",
      label: "Theatre",
      category: "Display",
      keywords: ["theatre", "wide", "layout"],
      pinEligible: false,
      disabled: !isDesktop,
      rightLabel: theatreEnabled ? "On" : "Off",
      run: () => {
        setActionsOpen(false);
        if (!isDesktop) return;
        setTheatreMode((v) => !v);
      },
    });

    items.push({
      id: "miniPlayer",
      label: "Mini player",
      category: "Display",
      keywords: ["mini", "picture", "dock"],
      pinEligible: false,
      rightLabel: miniEnabled ? "On" : "Off",
      run: () => {
        setActionsOpen(false);
        const next = !miniEnabled;
        setMiniEnabled(next);
        toast({
          variant: "info",
          title: next ? "Mini player enabled." : "Mini player disabled.",
          description: next
            ? "Navigate away from Watch and the video will keep playing."
            : "Leaving Watch will stop playback.",
          durationMs: 3500,
        });
      },
    });

    items.push({
      id: "audioOnly",
      label: "Audio-only",
      category: "Display",
      keywords: ["audio", "audio only"],
      pinEligible: false,
      rightLabel: audioOnlyMode ? "On" : "Off",
      run: () => {
        setActionsOpen(false);
        toggleAudioOnlyMode();
      },
    });

    items.push({
      id: "ambient",
      label: "Ambient",
      category: "Display",
      keywords: ["ambient", "glow", "background"],
      pinEligible: false,
      disabled: !isDesktop,
      rightLabel: ambientEnabled ? "On" : "Off",
      run: () => {
        setActionsOpen(false);
        if (!isDesktop) return;
        setAmbientMode((v) => !v);
      },
    });

    items.push({
      id: "chapters",
      label: "Chapters",
      category: "Panels",
      keywords: ["chapters", "timeline"],
      pinEligible: true,
      disabled: chapters.length === 0,
      run: () => {
        setActionsOpen(false);
        setChaptersOpen(true);
        queueMicrotask(() => setChaptersOpen(true));
      },
    });

    items.push({
      id: "transcript",
      label: "Transcript",
      category: "Panels",
      keywords: ["transcript", "captions", "text"],
      pinEligible: true,
      disabled: captionTracks.length === 0,
      run: () => {
        setActionsOpen(false);
        setTranscriptOpen(true);
      },
    });

    items.push({
      id: "shortcuts",
      label: "Keyboard shortcuts",
      category: "Help",
      keywords: ["keyboard", "shortcuts", "help", "keys"],
      pinEligible: true,
      run: () => {
        openShortcutsDialog();
      },
    });

    items.push({
      id: "reportProblem",
      label: "Report a problem",
      category: "Help",
      keywords: ["report", "problem", "bug"],
      pinEligible: false,
      run: () => {
        setActionsOpen(false);
        void onReportProblem();
      },
    });

    return items;
  }, [
    ambientEnabled,
    audioOnlyMode,
    authHeader,
    captionTracks.length,
    chapters.length,
    downloadBusy,
    isDesktop,
    likeBusy,
    miniEnabled,
    onAddToQueue,
    onDownload,
    onPlayNext,
    onReportProblem,
    openSaveDialog,
    openShareSheet,
    openShortcutsDialog,
    playbackRefreshBusy,
    refreshPlaybackUrl,
    router,
    setAmbientMode,
    setChaptersOpen,
    setMiniEnabled,
    setTheatreMode,
    setTranscriptOpen,
    startOver,
    theatreEnabled,
    toast,
    toggleAudioOnlyMode,
    toggleLike,
    toggleWatchLater,
    video?.likedByMe,
    watchLater,
    watchLaterBusy,
    watchPath,
  ]);

  const actionsById = useMemo(() => {
    const map = new Map<string, WatchAction>();
    for (const action of actions) {
      map.set(action.id, action);
    }
    return map;
  }, [actions]);

  const pinnedActions = useMemo(
    () =>
      normalizedPinnedActionIds
        .map((id) => actionsById.get(id))
        .filter(Boolean) as WatchAction[],
    [actionsById, normalizedPinnedActionIds],
  );

  const mobileBarActions = useMemo(
    () => pinnedActions.slice(0, MOBILE_BAR_ACTIONS),
    [pinnedActions],
  );

  const normalizedActionsQuery = useMemo(
    () => actionsQuery.trim().toLowerCase(),
    [actionsQuery],
  );

  const filteredActionSections = useMemo(() => {
    const q = normalizedActionsQuery;
    const categoryMatches = new Set<WatchActionCategory>();

    if (q) {
      for (const cat of categoryOrder) {
        if (cat.toLowerCase().includes(q)) categoryMatches.add(cat);
      }
    }

    const matchesAction = (action: WatchAction): boolean => {
      if (!q) return true;
      if (action.label.toLowerCase().includes(q)) return true;
      for (const kw of action.keywords) {
        if (kw.toLowerCase().includes(q)) return true;
      }
      return false;
    };

    const out: Array<{ category: WatchActionCategory; items: WatchAction[] }> = [];
    for (const cat of categoryOrder) {
      const inCat = actions.filter((a) => a.category === cat);
      const items = q
        ? categoryMatches.has(cat)
          ? inCat
          : inCat.filter(matchesAction)
        : inCat;
      if (items.length > 0) out.push({ category: cat, items });
    }
    return out;
  }, [actions, categoryOrder, normalizedActionsQuery]);

  const filteredPinEligibleActions = useMemo(() => {
    const q = normalizedActionsQuery;
    const categoryMatches = new Set<WatchActionCategory>();

    if (q) {
      for (const cat of categoryOrder) {
        if (cat.toLowerCase().includes(q)) categoryMatches.add(cat);
      }
    }

    const matchesAction = (action: WatchAction): boolean => {
      if (!q) return true;
      if (categoryMatches.has(action.category)) return true;
      if (action.label.toLowerCase().includes(q)) return true;
      for (const kw of action.keywords) {
        if (kw.toLowerCase().includes(q)) return true;
      }
      return false;
    };

    return actions.filter((a) => a.pinEligible && matchesAction(a));
  }, [actions, categoryOrder, normalizedActionsQuery]);

  const flatFilteredActionIds = useMemo(() => {
    if (actionsEditMode) return [];
    const ids: string[] = [];
    for (const section of filteredActionSections) {
      for (const action of section.items) ids.push(action.id);
    }
    return ids;
  }, [actionsEditMode, filteredActionSections]);

  const filteredActionIndexById = useMemo(() => {
    const map = new Map<string, number>();
    flatFilteredActionIds.forEach((id, idx) => map.set(id, idx));
    return map;
  }, [flatFilteredActionIds]);

  const focusFilteredActionAt = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(idx, flatFilteredActionIds.length - 1));
      const id = flatFilteredActionIds[clamped];
      if (!id) return;
      queueMicrotask(() => actionsItemRefs.current[id]?.focus());
    },
    [flatFilteredActionIds],
  );

  useEffect(() => {
    if (!actionsOpen) return;
    if (actionsEditMode) return;
    setActionsActiveIndex(0);
  }, [actionsEditMode, actionsOpen, normalizedActionsQuery]);

  const onActionsPanelKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (actionsEditMode) return;
      if (flatFilteredActionIds.length === 0) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = Math.min(actionsActiveIndex + 1, flatFilteredActionIds.length - 1);
        setActionsActiveIndex(next);
        focusFilteredActionAt(next);
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        const next = Math.max(actionsActiveIndex - 1, 0);
        setActionsActiveIndex(next);
        focusFilteredActionAt(next);
        return;
      }

      if (e.key === "Home") {
        e.preventDefault();
        setActionsActiveIndex(0);
        focusFilteredActionAt(0);
        return;
      }

      if (e.key === "End") {
        e.preventDefault();
        const last = flatFilteredActionIds.length - 1;
        setActionsActiveIndex(last);
        focusFilteredActionAt(last);
        return;
      }

      if (e.key === "Enter") {
        const id = flatFilteredActionIds[actionsActiveIndex];
        const el = id ? actionsItemRefs.current[id] : null;
        if (!el) return;
        if (el.disabled) {
          e.preventDefault();
          return;
        }
        el.click();
      }
    },
    [actionsActiveIndex, actionsEditMode, flatFilteredActionIds, focusFilteredActionAt],
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <div className={cx("h-8 w-72", ui.skeleton)} />
        <div className={cx("aspect-video w-full", ui.skeleton)} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-5">
        <div className={cx(ui.banner.base, ui.banner.error, "p-5")}>
          <div className="text-sm font-medium">Couldn’t load this video</div>
          <div className="mt-1 text-sm text-muted-foreground">{error}</div>
          <div className="mt-4 flex gap-2">
            <Link
              href="/"
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Back
            </Link>
            <button
              type="button"
              onClick={() => location.reload()}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Reload
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!video || !playback) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-6">
        <div className="text-sm text-muted-foreground">Missing data.</div>
      </div>
    );
  }

  const creatorDisplayName = (video.creatorDisplayName ?? "").trim();
  const creatorName = creatorDisplayName || (creatorUserId ? shortId(creatorUserId) : null);
  const viewCountLabel = `${formatViewCount(video.viewCount) ?? "—"} views`;
  const likeCountLabel = `${formatViewCount(video.likeCount) ?? "—"} likes`;
  const tags = videoTags;
  const ambientBackdropUrl = (video.thumbnailUrl ?? "").trim() || null;

  const menuItemClass = cx(
    "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    "text-foreground hover:bg-surface-2 active:bg-surface-2/80",
    "disabled:cursor-not-allowed disabled:opacity-50",
  );

  const anyModalOpen =
    saveOpen ||
    shareSheetOpen ||
    actionsOpen ||
    sleepTimerOpen ||
    abRepeatOpen ||
    captionStyleOpen ||
    reportOpen ||
    shortcutsOpen;

  return (
    <>
    <div
      className={cx(
        "space-y-6 pb-24 lg:pb-0",
        theatreEnabled
          ? null
          : "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(360px,420px)] lg:items-start lg:gap-6 lg:space-y-0 xl:gap-8",
      )}
    >
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{video.title}</h1>
              <span className="rounded-full border border-border bg-surface px-2 py-1 text-[10px] font-medium text-muted-foreground">
                {video.status === "published" ? "Published" : "Unlisted"}
              </span>
              <span className="rounded-full border border-border bg-surface px-2 py-1 text-[10px] font-medium text-muted-foreground">
                {viewCountLabel}
              </span>
              <span className="rounded-full border border-border bg-surface px-2 py-1 text-[10px] font-medium text-muted-foreground">
                {likeCountLabel}
              </span>
            </div>

            {creatorUserId && creatorName ? (
              <Link
                href={`/channel/${encodeURIComponent(creatorUserId)}`}
                className="inline-flex min-w-0 max-w-full items-center gap-2 pt-1 text-sm text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <UserAvatar
                  src={video.creatorAvatarUrl ?? null}
                  name={creatorName}
                  alt={creatorName}
                  size={28}
                />
                <span className="min-w-0 truncate font-medium">{creatorName}</span>
              </Link>
            ) : null}

            {hasQueueContext || hasGroupContext ? (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                <span>Playing from</span>
                {hasQueueContext && hasGroupContext ? (
                  <div className="inline-flex overflow-hidden rounded-full border border-border bg-surface">
                    <button
                      type="button"
                      onClick={() => setPlaySource("queue")}
                      className={cx(
                        "px-3 py-1 text-[11px] font-medium transition",
                        playSource === "queue"
                          ? "bg-surface-2 text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Queue
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlaySource("group")}
                      className={cx(
                        "px-3 py-1 text-[11px] font-medium transition",
                        playSource === "group"
                          ? "bg-surface-2 text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {contextGroupName ? contextGroupName : "Playlist"}
                    </button>
                  </div>
                ) : (
                  <span className="text-foreground">
                    {playSource === "queue"
                      ? "Queue"
                      : playSource === "group" && contextGroupName
                        ? contextGroupName
                        : playSource === "group"
                          ? "Playlist"
                          : "Browse"}
                  </span>
                )}

                {playSource === "queue" ? (
                  <Link
                    href="/queue"
                    className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  >
                    Open
                  </Link>
                ) : playSource === "group" && normalizedGroupId ? (
                  <Link
                    href={
                      authHeader
                        ? `/groups/${encodeURIComponent(normalizedGroupId)}`
                        : `/playlists/${encodeURIComponent(normalizedGroupId)}`
                    }
                    className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  >
                    Open
                  </Link>
                ) : null}
              </div>
            ) : null}

            {tags.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {tags.map((tag) => (
                  <Link
                    key={tag}
                    href={`/tags/${encodeURIComponent(tag)}`}
                    className="rounded-full border border-border bg-surface px-2 py-1 text-[11px] font-medium text-muted-foreground transition hover:border-muted-foreground/40 hover:text-foreground"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>
            ) : null}
            {authHeader && groupBadges.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <div className="text-xs text-muted-foreground">In groups:</div>
                {groupBadges.map((g) => (
                  <Link
                    key={g.groupId}
                    href={`/groups/${encodeURIComponent(g.groupId)}`}
                    className="rounded-full border border-border bg-surface px-2 py-1 text-[11px] font-medium text-muted-foreground transition hover:border-muted-foreground/40 hover:text-foreground"
                  >
                    {g.name}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="hidden max-w-full items-center gap-2 overflow-x-auto pb-1 lg:flex lg:flex-nowrap lg:pb-0">
              {authHeader ? (
                <>
                  {pinnedActions.slice(0, DESKTOP_PRIMARY_ACTIONS).map((action) => {
                    const label = (() => {
                      if (action.id === "watchLater") return watchLater === true ? "★ Saved" : "☆ Watch later";
                      if (action.id === "like") {
                        return likeBusy ? "Saving…" : video.likedByMe === true ? "♥ Liked" : "♡ Like";
                      }
                      return action.label;
                    })();

                    return (
                      <button
                        key={action.id}
                        ref={
                          action.id === "save"
                            ? saveButtonRef
                            : action.id === "share"
                              ? shareButtonRef
                              : undefined
                        }
                        type="button"
                        onClick={action.run}
                        disabled={action.disabled}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.sm, "shrink-0")}
                      >
                        {label}
                      </button>
                    );
                  })}
                </>
              ) : (
                <button
                  ref={shareButtonRef}
                  type="button"
                  onClick={openShareSheet}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm, "shrink-0")}
                >
                  Share
                </button>
              )}

              <button
                ref={actionsButtonRef}
                type="button"
                onClick={openActionsSheet}
                className={cx(ui.button.base, ui.button.secondary, ui.button.icon, "shrink-0")}
                aria-label="More actions"
              >
                ⋯
              </button>
            </div>
          </div>

        </div>

        {video.status !== "published" ? (
          <div className={cx(ui.banner.base, ui.banner.info)}>
            <div className="font-medium">Unlisted</div>
            <div className="mt-1 text-muted-foreground">
              Anyone with the link can watch. It won’t appear on Browse/Search until an
              admin publishes it.
              {isAdmin ? (
                <>
                  {" "}
                  Publish in{" "}
                  <Link
                    className="text-foreground underline underline-offset-4 hover:opacity-90"
                    href="/admin"
                  >
                    Admin
                  </Link>
                  .
                </>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="relative">
          {ambientEnabled ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-10 z-0 overflow-hidden rounded-[2.5rem]"
            >
              {ambientBackdropUrl ? (
                <>
                  <div
                    className="absolute inset-0 scale-110 bg-cover bg-center opacity-60 blur-3xl"
                    style={{ backgroundImage: `url(${ambientBackdropUrl})` }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/70 to-transparent" />
                </>
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-accent/25 via-surface to-transparent blur-3xl opacity-80" />
              )}
            </div>
          ) : null}

          <div className="relative z-10 overflow-hidden rounded-2xl border border-border bg-black">
            <div ref={setDockTarget} className="w-full" />

          {upNextVisible && nextVideo ? (
            <div className="absolute inset-0 flex items-end justify-end bg-black/50 p-4 sm:p-6">
              <div className="w-full max-w-sm rounded-2xl border border-border bg-surface/95 p-4 text-foreground shadow-sm backdrop-blur">
                <div className="text-xs font-semibold text-muted-foreground">
                  Up next
                  {contextNextVideo &&
                  normalizedGroupId &&
                  nextVideo.videoId === contextNextVideo.videoId ? (
                    <span className="font-normal">
                      {contextGroupName ? ` in ${contextGroupName}` : " in this group"}
                    </span>
                  ) : null}
                </div>

                <div className="mt-3 flex gap-3">
                  <div className="w-32 shrink-0 overflow-hidden rounded-xl border border-border bg-surface-2">
                    <VideoCover thumbnailUrl={nextVideo.thumbnailUrl} />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">
                      {nextVideo.title}
                    </div>
                    <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {nextVideo.description || "—"}
                    </div>
                    {autoplayNextEnabled && upNextCountdownSeconds !== null ? (
                      <div className="mt-2 text-xs text-muted-foreground">
                        Playing next in{" "}
                        <span className="text-foreground">
                          {upNextCountdownSeconds}s
                        </span>
                        …
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={autoplayNextEnabled}
                      className={ui.control.checkbox}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        setAutoplayNextEnabled(enabled);
                        if (
                          enabled &&
                          upNextVisible &&
                          upNextCountdownSeconds === null
                        ) {
                          setUpNextCountdownSeconds(5);
                        }
                      }}
                    />
                    Autoplay next
                  </label>

                  <div className="flex flex-wrap gap-2">
                    {autoplayNextEnabled && upNextCountdownSeconds !== null ? (
                      <button
                        type="button"
                        onClick={cancelUpNext}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                      >
                        Cancel
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={playNextNow}
                      className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
                    >
                      Play next
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

            {autoplay === "blocked" ? (
              <div className="absolute inset-0 grid place-items-center bg-black/40 p-6">
                <button
                  type="button"
                  onClick={() => {
                    userPausedRef.current = false;
                    void attemptAutoplay();
                  }}
                  className={cx(
                    ui.button.base,
                    ui.button.primary,
                    "px-5 py-3 text-sm font-semibold shadow-sm",
                  )}
                >
                  Click to play
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {autoplay === "muted" ? (
          <div className="rounded-2xl border border-border bg-surface p-4 text-xs text-muted-foreground">
            Playing muted (browser autoplay policy).
          </div>
        ) : null}


        <div className="space-y-4">
          {video.description ? (
            <div className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold">Description</div>
                  {authHeader && resumeAt && resumeAt > 0 && startAtSeconds === null ? (
                    <div className="text-xs text-muted-foreground">
                      Resume available at <span className="text-foreground">{formatSeconds(resumeAt)}</span>.
                    </div>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => setDescriptionExpanded((v) => !v)}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  {descriptionExpanded ? "Show less" : "Show more"}
                </button>
              </div>
              <div
                className={cx(
                  "mt-3 whitespace-pre-wrap text-sm text-muted-foreground",
                  descriptionExpanded ? null : "line-clamp-4",
                )}
              >
                {video.description}
              </div>
            </div>
          ) : null}

          {chapters.length > 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold">Chapters</div>
                  <div className="text-xs text-muted-foreground">
                    {structuredChaptersLoading
                      ? "Loading…"
                      : structuredChapters.length > 0
                        ? "Structured"
                        : "From description"}{" "}
                    · {chapters.length}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setChaptersOpen((v) => !v)}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  {chaptersOpen ? "Hide" : "Show"}
                </button>
              </div>

              {chaptersOpen ? (
                <div className="mt-3 max-h-80 space-y-1 overflow-auto pr-1">
                  {chapters.map((ch) => {
                    const active =
                      activeChapterSeconds !== null && ch.seconds === activeChapterSeconds;
                    return (
                      <div
                        key={`${ch.seconds}-${ch.title}`}
                        className={cx(
                          "flex items-center gap-2 rounded-xl border px-2 py-1 transition",
                          active
                            ? "border-accent/70 bg-accent/10"
                            : "border-border bg-surface-2 hover:border-muted-foreground/40",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => onJumpToChapter(ch.seconds)}
                          className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="shrink-0 text-xs font-semibold text-foreground">
                            {formatSeconds(ch.seconds)}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                            {ch.title}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {active ? "Now" : "→"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onCopyChapterLink(ch.seconds)}
                          className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                          title="Copy chapter link"
                          aria-label={`Copy chapter link at ${formatSeconds(ch.seconds)}`}
                        >
                          ⧉
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {captionTracks.length > 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold">Transcript</div>
                  <div className="text-xs text-muted-foreground">
                    {selectedCaption?.label ?? selectedCaption?.lang ?? "Captions"}
                    {transcriptOpen ? (
                      <> · {filteredTranscriptCues.length}{transcriptQuery.trim() ? " matches" : " lines"}</>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTranscriptOpen((v) => !v)}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  {transcriptOpen ? "Close" : "Open"}
                </button>
              </div>

              {transcriptOpen ? (
                <>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      value={transcriptQuery}
                      onChange={(e) => setTranscriptQuery(e.target.value)}
                      placeholder="Search transcript"
                      className={cx(
                        "h-9 w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground sm:w-64",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      )}
                    />
                    {transcriptQuery.trim() ? (
                      <button
                        type="button"
                        onClick={onNextTranscriptMatch}
                        disabled={transcriptMatchIndices.length === 0}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                      >
                        Next match
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void onCopyTranscript(false)}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      {transcriptQuery.trim() ? "Copy matches" : "Copy transcript"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onCopyTranscript(true)}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      Copy + time
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadTranscript(true)}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      Download .txt
                    </button>
                    {transcriptError ? (
                      <button
                        type="button"
                        onClick={() => setTranscriptReloadToken((v) => v + 1)}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                      >
                        Retry
                      </button>
                    ) : null}
                  </div>

                  {transcriptLoading ? (
                    <div className="mt-3 space-y-2">
                      <div className={cx("h-9", ui.skeleton)} />
                      <div className={cx("h-9", ui.skeleton)} />
                      <div className={cx("h-9", ui.skeleton)} />
                    </div>
                  ) : transcriptError ? (
                    <div className="mt-3 rounded-xl border border-border bg-surface-2 p-3 text-xs text-muted-foreground">
                      {transcriptError}
                    </div>
                  ) : filteredTranscriptCues.length == 0 ? (
                    <div className="mt-3 rounded-xl border border-border bg-surface-2 p-3 text-xs text-muted-foreground">
                      No transcript lines.
                    </div>
                  ) : (
                    <div className="mt-3 max-h-80 space-y-1 overflow-auto pr-1">
                      {filteredTranscriptCues.map((cue) => {
                        const active =
                          activeTranscriptCueStart !== null &&
                          Math.abs(cue.startSeconds - activeTranscriptCueStart) < 0.01;
                        return (
                          <button
                            key={`${cue.startSeconds}-${cue.endSeconds}-${cue.text}`}
                            type="button"
                            onClick={() => onJumpToChapter(cue.startSeconds)}
                            className={cx(
                              "flex w-full items-start gap-3 rounded-xl border border-border bg-surface-2 px-3 py-2 text-left text-xs transition",
                              active
                                ? "border-accent/70 bg-accent/10"
                                : "hover:border-muted-foreground/40",
                              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            )}
                          >
                            <span className="shrink-0 tabular-nums text-[11px] font-semibold text-foreground">
                              {formatSeconds(cue.startSeconds)}
                            </span>
                            <span className="min-w-0 flex-1 text-[11px] text-muted-foreground">
                              {renderHighlightedText(cue.text, transcriptQuery)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : null}
            </div>
          ) : null}
        </div>


        <div className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <div>
            Playback URL expires at{" "}
            <span className="text-foreground">{playback.expiresAt}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/upload"
              className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
            >
              Upload another
            </Link>
            <Link
              href="/"
              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
            >
              Back to Browse
            </Link>
          </div>
        </div>
      </div>

      {normalizedGroupId || showQueueRail || showRelatedRail || showLatestRail ? (
        <aside
          className={cx(
            "space-y-4",
            theatreEnabled
              ? null
              : "lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-auto lg:pr-1",
          )}
        >
          {showQueueRail ? (
            <details
              open={railPrefs.queueOpen}
              onToggle={(e) => {
                const open = (e.currentTarget as HTMLDetailsElement).open;
                setRailPrefs((prev) => (prev.queueOpen === open ? prev : { ...prev, queueOpen: open }));
              }}
              className="rounded-2xl border border-border bg-surface p-4"
            >
              <summary className="list-none text-sm font-semibold [&::-webkit-details-marker]:hidden">
                Queue{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  ({queueItems.length})
                </span>
              </summary>

              <div className="mt-3 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <Link
                    href="/queue"
                    className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  >
                    Open queue
                  </Link>
                  <button
                    type="button"
                    className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                    onClick={() => void onCopyQueueLink()}
                    title="Copy queue link"
                  >
                    Copy link
                  </button>
                  <button
                    type="button"
                    className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                    onClick={() => {
                      clearQueue();
                      toast({ variant: "info", title: "Queue cleared." });
                    }}
                  >
                    Clear
                  </button>
                </div>

                <div className="space-y-2">
                  {queueItems.map((it, idx) => {
                    const active = it.videoId === videoId;
                    return (
                      <div
                        key={it.videoId}
                        className={cx(
                          "flex items-center gap-2 rounded-xl border p-2",
                          active
                            ? "border-accent/40 bg-accent/10"
                            : "border-border bg-surface",
                        )}
                      >
                        <Link
                          href={`/watch/${encodeURIComponent(it.videoId)}`}
                          className="flex min-w-0 flex-1 items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="w-24 shrink-0 overflow-hidden rounded-lg border border-border bg-surface-2">
                            <VideoCover thumbnailUrl={it.thumbnailUrl ?? null} />
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold">
                              {normalizeQueueTitle(it)}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                              {active ? "Now playing" : it.videoId}
                            </div>
                          </div>
                        </Link>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                            onClick={() => moveQueueItem(it.videoId, idx - 1)}
                            disabled={idx === 0}
                            aria-label="Move up"
                            title="Move up"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                            onClick={() => moveQueueItem(it.videoId, idx + 1)}
                            disabled={idx === queueItems.length - 1}
                            aria-label="Move down"
                            title="Move down"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                            onClick={() => {
                              removeFromQueue(it.videoId);
                              toast({ variant: "info", title: "Removed from queue." });
                            }}
                            aria-label="Remove"
                            title="Remove"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </details>
          ) : null}

          {normalizedGroupId ? (
            <details
              open={railPrefs.upNextOpen}
              onToggle={(e) => {
                const open = (e.currentTarget as HTMLDetailsElement).open;
                setRailPrefs((prev) => (prev.upNextOpen === open ? prev : { ...prev, upNextOpen: open }));
              }}
              className="rounded-2xl border border-border bg-surface p-4"
            >
              <summary className="list-none text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <span>
                  Up next{contextGroupName ? ` in ${contextGroupName}` : ""}
                </span>
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {contextLoading ? "(Loading…)" : contextItems.length > 0 ? `(${contextItems.length})` : ""}
                </span>
              </summary>

              <div className="mt-3 space-y-3">
                <Link
                  href={
                    authHeader
                      ? `/groups/${encodeURIComponent(normalizedGroupId)}`
                      : `/playlists/${encodeURIComponent(normalizedGroupId)}`
                  }
                  className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                >
                  Open playlist
                </Link>

                {contextLoading ? (
                  <div className="space-y-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                      <div key={i} className={cx("h-20", ui.skeleton)} />
                    ))}
                  </div>
                ) : contextError ? (
                  <div className={cx(ui.banner.base, ui.banner.error)}>
                    <div className="font-medium">Couldn’t load group context</div>
                    <div className="mt-1 text-muted-foreground">{contextError}</div>
                  </div>
                ) : contextVideos.length === 0 ? (
                  <div className="rounded-2xl border border-border bg-surface p-4 text-xs text-muted-foreground">
                    This group has no videos yet.
                  </div>
                ) : contextItems.length === 0 ? (
                  <div className="rounded-2xl border border-border bg-surface p-4 text-xs text-muted-foreground">
                    {contextVideos.some((v) => v.videoId === videoId)
                      ? "You’re at the end of this group."
                      : "This video isn’t part of the selected group."}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {contextItems.map((v) => (
                      <MoreVideoRow
                        key={v.videoId}
                        video={v}
                        href={
                          groupContextQuery
                            ? `/watch/${encodeURIComponent(v.videoId)}?${groupContextQuery}`
                            : `/watch/${encodeURIComponent(v.videoId)}`
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            </details>
          ) : null}

          {showRelatedRail ? (
            <details
              open={railPrefs.relatedOpen}
              onToggle={(e) => {
                const open = (e.currentTarget as HTMLDetailsElement).open;
                setRailPrefs((prev) => (prev.relatedOpen === open ? prev : { ...prev, relatedOpen: open }));
              }}
              className="rounded-2xl border border-border bg-surface p-4"
            >
              <summary className="flex list-none items-baseline justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <span>Related</span>
                <span className="text-xs font-normal text-muted-foreground">{relatedSubtitle}</span>
              </summary>
              <div className="mt-3">
                {relatedByCreator.loading || relatedByTag.loading ? (
                  <div className="space-y-3">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className={cx("h-20", ui.skeleton)} />
                    ))}
                  </div>
                ) : related.items.length === 0 ? null : (
                  <div className="space-y-2">
                    {related.items.map((v) => (
                      <MoreVideoRow key={v.videoId} video={v} />
                    ))}
                  </div>
                )}
              </div>
            </details>
          ) : null}

          {showLatestRail ? (
            <details
              open={railPrefs.moreOpen}
              onToggle={(e) => {
                const open = (e.currentTarget as HTMLDetailsElement).open;
                setRailPrefs((prev) => (prev.moreOpen === open ? prev : { ...prev, moreOpen: open }));
              }}
              className="rounded-2xl border border-border bg-surface p-4"
            >
              <summary className="flex list-none items-baseline justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <span>More videos</span>
                <span className="text-xs font-normal text-muted-foreground">Latest</span>
              </summary>
              <div className="mt-3">
                {moreVideos.loading ? (
                  <div className="space-y-3">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className={cx("h-20", ui.skeleton)} />
                    ))}
                  </div>
                ) : moreVideoItems.length === 0 ? null : (
                  <div className="space-y-2">
                    {moreVideoItems.map((v) => (
                      <MoreVideoRow key={v.videoId} video={v} />
                    ))}
                    {moreVideos.hasMore ? (
                      <button
                        type="button"
                        onClick={moreVideos.loadMore}
                        disabled={moreVideos.loadingMore}
                        className={cx(
                          "w-full",
                          ui.button.base,
                          ui.button.secondary,
                          ui.button.md,
                        )}
                      >
                        {moreVideos.loadingMore ? "Loading…" : "Load more"}
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            </details>
          ) : null}
        </aside>
      ) : null}
    </div>

      {!isDesktop && !anyModalOpen ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 py-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]">
            {authHeader ? (
              <>
                {mobileBarActions.map((action) => {
                  const label = (() => {
                    if (action.id === "watchLater") return watchLater === true ? "★ Saved" : "☆ Watch later";
                    if (action.id === "like") {
                      return likeBusy ? "Saving…" : video.likedByMe === true ? "♥ Liked" : "♡ Like";
                    }
                    return action.label;
                  })();

                  return (
                    <button
                      key={action.id}
                      ref={
                        action.id === "save"
                          ? saveButtonRef
                          : action.id === "share"
                            ? shareButtonRef
                            : undefined
                      }
                      type="button"
                      onClick={action.run}
                      disabled={action.disabled}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.sm, "shrink-0")}
                    >
                      {label}
                    </button>
                  );
                })}
              </>
            ) : (
              <button
                ref={shareButtonRef}
                type="button"
                onClick={openShareSheet}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm, "shrink-0")}
              >
                Share
              </button>
            )}

            <button
              type="button"
              onClick={openActionsSheet}
              className={cx(ui.button.base, ui.button.secondary, ui.button.icon, "ml-auto shrink-0")}
              aria-label="More actions"
            >
              ⋯
            </button>
          </div>
        </div>
      ) : null}

      {actionsOpen ? (
        <div className="fixed inset-0 z-50 bg-black/40" role="presentation" onClick={closeActionsSheet}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Actions"
            className={cx(
              "fixed inset-x-0 bottom-0 max-h-[85vh] overflow-hidden rounded-t-2xl border border-border bg-surface shadow-2xl",
              "sm:inset-x-1/2 sm:bottom-auto sm:top-24 sm:max-h-[70vh] sm:w-[min(34rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:rounded-2xl",
            )}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={onActionsPanelKeyDown}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border p-3">
              <div>
                <div className="text-sm font-semibold">Actions</div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {actionsEditMode
                    ? `Pin up to ${MAX_PINNED_ACTIONS} actions. Desktop shows the first ${DESKTOP_PRIMARY_ACTIONS}; mobile shows the first ${MOBILE_BAR_ACTIONS}.`
                    : "Search and run actions without clutter."}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActionsEditMode((v) => !v)}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  {actionsEditMode ? "Done" : "Customize"}
                </button>
                <button
                  type="button"
                  onClick={closeActionsSheet}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  Close
                </button>
              </div>
            </div>

            <div className="p-3">
              <input
                ref={actionsSearchRef}
                value={actionsQuery}
                onChange={(e) => setActionsQuery(e.target.value)}
                onKeyDown={onActionsPanelKeyDown}
                placeholder="Search actions"
                className={cx(
                  "h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                )}
                aria-label="Search actions"
              />

              <div className="mt-3 max-h-[calc(85vh-7rem)] overflow-auto pr-1 sm:max-h-[calc(70vh-7rem)]">
                {actionsEditMode ? (
                  <div className="space-y-5">
                    <div className="rounded-2xl border border-border bg-surface p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold">Primary actions</div>
                          <div className="mt-1 text-xs text-muted-foreground">
                            Pinned actions appear in the top row (desktop) and bottom bar (mobile).
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={resetPinnedActions}
                          className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                        >
                          Reset
                        </button>
                      </div>

                      <div className="mt-3 space-y-2">
                        {normalizedPinnedActionIds.map((id, idx) => {
                          const action = actionsById.get(id);
                          if (!action) return null;
                          return (
                            <div
                              key={id}
                              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium">{action.label}</div>
                                <div className="mt-0.5 text-xs text-muted-foreground">{action.category}</div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => movePinnedAction(id, -1)}
                                  disabled={idx === 0}
                                  className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                                  aria-label="Move up"
                                  title="Move up"
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  onClick={() => movePinnedAction(id, 1)}
                                  disabled={idx === normalizedPinnedActionIds.length - 1}
                                  className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                                  aria-label="Move down"
                                  title="Move down"
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  onClick={() => unpinAction(id)}
                                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                                >
                                  Unpin
                                </button>
                              </div>
                            </div>
                          );
                        })}
                        {normalizedPinnedActionIds.length === 0 ? (
                          <div className="text-xs text-muted-foreground">No pinned actions.</div>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-muted-foreground">Pin eligible</div>
                      {filteredPinEligibleActions.length === 0 ? (
                        <div className="rounded-2xl border border-border bg-surface p-3 text-xs text-muted-foreground">
                          No actions match your search.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {filteredPinEligibleActions.map((action) => {
                            const pinned = normalizedPinnedActionIds.includes(action.id);
                            return (
                              <div
                                key={action.id}
                                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3 py-2"
                              >
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-medium">{action.label}</div>
                                  <div className="mt-0.5 text-xs text-muted-foreground">{action.category}</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => (pinned ? unpinAction(action.id) : pinAction(action.id))}
                                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                                >
                                  {pinned ? "Unpin" : "Pin"}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4" role="menu" aria-label="Action list">
                    {filteredActionSections.map((section) => (
                      <div key={section.category} className="space-y-2">
                        <div className="text-xs font-semibold text-muted-foreground">{section.category}</div>
                        <div className="space-y-1">
                          {section.items.map((action) => {
                            const idx = filteredActionIndexById.get(action.id) ?? 0;
                            const active = idx === actionsActiveIndex;
                            return (
                              <button
                                key={action.id}
                                ref={(el) => {
                                  actionsItemRefs.current[action.id] = el;
                                }}
                                type="button"
                                className={cx(menuItemClass, active ? "bg-surface-2" : null)}
                                disabled={action.disabled}
                                onMouseEnter={() => setActionsActiveIndex(idx)}
                                onFocus={() => setActionsActiveIndex(idx)}
                                onClick={action.run}
                                role="menuitem"
                              >
                                <span>{action.label}</span>
                                <span className="text-muted-foreground">{action.rightLabel ?? ""}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {shareSheetOpen ? (
        <div
          className="fixed inset-0 z-50 bg-black/40 p-4"
          role="presentation"
          onClick={closeShareSheet}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Share"
            className="mx-auto w-full max-w-3xl overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="max-h-[85vh] overflow-y-auto overscroll-contain p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold">Share</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Copy a link variant, show a QR code, or copy an embed snippet.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeShareSheet}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  Close
                </button>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_240px]">
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-muted-foreground">Link</div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        ref={shareUrlInputRef}
                        value={shareUrl}
                        readOnly
                        onFocus={(e) => e.currentTarget.select()}
                        className={cx(
                          "h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        )}
                        aria-label="Share link"
                      />
                      <button
                        type="button"
                        onClick={() => void onCopyShareLink()}
                        className={cx(ui.button.base, ui.button.primary, ui.button.sm, "shrink-0")}
                      >
                        Copy link
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-border bg-surface-2 p-4">
                    <div className="text-xs font-semibold text-muted-foreground">Link variant</div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(["plain", "time", "clip"] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => {
                            const currentTime = Math.max(
                              0,
                              Math.floor(videoRef.current?.currentTime ?? 0),
                            );
                            if (v === "time") setShareTimeSeconds(currentTime);
                            if (v === "clip") {
                              setClipStartSeconds(currentTime);
                              setClipEndSeconds(null);
                            }
                            setShareVariant(v);
                          }}
                          className={cx(
                            ui.button.base,
                            shareVariant === v ? ui.button.primary : ui.button.secondary,
                            ui.button.xs,
                          )}
                        >
                          {v === "plain" ? "Plain" : v === "time" ? "At time" : "Clip"}
                        </button>
                      ))}
                    </div>

                    {shareVariant === "time" ? (
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                        <div className="text-xs text-muted-foreground">
                          Time:{" "}
                          <span className="text-foreground">
                            {formatIsoFromSeconds(shareTimeSeconds)}
                          </span>
                        </div>
                        <div className="flex flex-1 gap-2">
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={String(Math.max(0, Math.floor(shareTimeSeconds)))}
                            onChange={(e) => {
                              const n = Number(e.target.value);
                              if (Number.isFinite(n) && n >= 0) setShareTimeSeconds(Math.floor(n));
                            }}
                            className={cx(ui.control.base, "h-10 w-full")}
                            aria-label="Start time seconds"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShareTimeSeconds(
                                Math.max(0, Math.floor(videoRef.current?.currentTime ?? 0)),
                              )
                            }
                            className={cx(
                              ui.button.base,
                              ui.button.secondary,
                              ui.button.sm,
                              "shrink-0",
                            )}
                          >
                            Use current
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {shareVariant === "clip" ? (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <div className="text-[11px] font-semibold text-muted-foreground">Start</div>
                          <div className="flex gap-2">
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={String(Math.max(0, Math.floor(clipStartSeconds ?? 0)))}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (Number.isFinite(n) && n >= 0) setClipStartSeconds(Math.floor(n));
                              }}
                              className={cx(ui.control.base, "h-10 w-full")}
                              aria-label="Clip start seconds"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setClipStartSeconds(
                                  Math.max(0, Math.floor(videoRef.current?.currentTime ?? 0)),
                                )
                              }
                              className={cx(ui.button.base, ui.button.secondary, ui.button.sm, "shrink-0")}
                            >
                              Now
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="text-[11px] font-semibold text-muted-foreground">End (optional)</div>
                          <div className="flex gap-2">
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={
                                clipEndSeconds == null
                                  ? ""
                                  : String(Math.max(0, Math.floor(clipEndSeconds)))
                              }
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (!raw.trim()) {
                                  setClipEndSeconds(null);
                                  return;
                                }
                                const n = Number(raw);
                                if (Number.isFinite(n) && n >= 0) setClipEndSeconds(Math.floor(n));
                              }}
                              className={cx(ui.control.base, "h-10 w-full")}
                              aria-label="Clip end seconds"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setClipEndSeconds(Math.max(0, Math.floor(videoRef.current?.currentTime ?? 0)))
                              }
                              className={cx(ui.button.base, ui.button.secondary, ui.button.sm, "shrink-0")}
                            >
                              Now
                            </button>
                          </div>
                        </div>
                        <div className="sm:col-span-2 text-xs text-muted-foreground">
                          Clip uses query params <span className="text-foreground">t</span> and{" "}
                          <span className="text-foreground">end</span>.
                        </div>
                      </div>
                    ) : null}

                    <label className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={shareIncludeContext}
                        disabled={!normalizedGroupId}
                        className={ui.control.checkbox}
                        onChange={(e) => setShareIncludeContext(e.target.checked)}
                      />
                      Include playlist context (groupId)
                    </label>
                  </div>

                  <div className="rounded-2xl border border-border bg-surface-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-muted-foreground">Embed</div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          Uses the dedicated embed page.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onCopyEmbedSnippet()}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                      >
                        Copy embed code
                      </button>
                    </div>
                    <pre className="mt-2 overflow-x-auto rounded-xl border border-border bg-surface px-3 py-2 text-[11px] text-foreground">
                      <code>{embedSnippet}</code>
                    </pre>
                  </div>
                </div>

                <div className="rounded-2xl border border-border bg-surface-2 p-4">
                  <div className="text-xs font-semibold text-muted-foreground">QR code</div>
                  <div className="mt-3 flex items-center justify-center">
                    {shareQrSvg ? (
                      <svg
                        viewBox={`0 0 ${shareQrSvg.size} ${shareQrSvg.size}`}
                        className="h-44 w-44 rounded-xl bg-white p-2"
                        role="img"
                        aria-label="QR code for share link"
                      >
                        <path d={shareQrSvg.path} fill="black" />
                      </svg>
                    ) : (
                      <div className="text-xs text-muted-foreground">QR unavailable for this link.</div>
                    )}
                  </div>
                  <div className="mt-3 text-xs text-muted-foreground">
                    QR encodes the current link variant.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {shortcutsOpen ? (
        <div
          className="fixed inset-0 z-50 bg-black/40 p-4"
          role="presentation"
          onClick={() => {
            setShortcutsOpen(false);
            restoreLastFocus();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            className="mx-auto w-full max-w-lg rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">Keyboard shortcuts</div>
              <button
                type="button"
                onClick={() => {
                  setShortcutsOpen(false);
                  restoreLastFocus();
                }}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Close
              </button>
            </div>

            <div className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-3 py-2">
                <div>Play / Pause</div>
                <div className="font-mono text-xs text-muted-foreground">Space</div>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-3 py-2">
                <div>Seek ±5s</div>
                <div className="font-mono text-xs text-muted-foreground">← / →</div>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-3 py-2">
                <div>Seek ±10s</div>
                <div className="font-mono text-xs text-muted-foreground">J / L</div>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-3 py-2">
                <div>Toggle captions</div>
                <div className="font-mono text-xs text-muted-foreground">C</div>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-3 py-2">
                <div>Close dialogs</div>
                <div className="font-mono text-xs text-muted-foreground">Esc</div>
              </div>
            </div>

            <div className="mt-3 text-xs text-muted-foreground">
              Some shortcuts depend on your browser and player focus.
            </div>
          </div>
        </div>
      ) : null}

      {saveOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/40 p-4"
          role="presentation"
          onClick={closeSaveDialog}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Save to playlist"
            className="mx-auto w-full max-w-3xl rounded-2xl border border-border bg-surface p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Save to playlist</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Add or remove this video from your playlists (groups).
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/groups"
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  onClick={closeSaveDialog}
                >
                  My playlists
                </Link>
                <button
                  type="button"
                  onClick={closeSaveDialog}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  Close
                </button>
              </div>
            </div>

            {authHeader ? (
              <div className="mt-4 space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  {myGroups.length > 0 ? (
                    <input
                      value={groupsQuery}
                      onChange={(e) => setGroupsQuery(e.target.value)}
                      placeholder="Search playlists"
                      className={cx(
                        "h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground sm:w-64",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      )}
                      aria-label="Search playlists"
                      disabled={createGroupBusy}
                    />
                  ) : null}

                  <div className="flex w-full gap-2">
                    <input
                      value={createGroupName}
                      onChange={(e) => setCreateGroupName(e.target.value)}
                      placeholder="New playlist name"
                      className={cx(
                        "h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      )}
                      aria-label="New playlist name"
                      disabled={createGroupBusy}
                    />
                    <select
                      value={createGroupVisibility}
                      onChange={(e) =>
                        setCreateGroupVisibility(e.target.value as GroupVisibility)
                      }
                      className={cx(
                        "h-10 rounded-xl border border-border bg-surface px-3 text-sm text-foreground",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      )}
                      aria-label="Playlist visibility"
                      disabled={createGroupBusy}
                    >
                      <option value="private">Private</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="public">Public</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void onCreateGroup()}
                      disabled={createGroupBusy}
                      className={cx(ui.button.base, ui.button.primary, ui.button.sm, "shrink-0")}
                    >
                      {createGroupBusy ? "Creating…" : "Create"}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {!authHeader ? (
              <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4">
                <div className="text-sm font-medium">Log in to save to playlists</div>
                <div className="mt-1 text-sm text-muted-foreground">
                  Save published videos to your playlists to watch later.
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link
                    href={loginHref(watchPath)}
                    className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                    onClick={closeSaveDialog}
                  >
                    Log in
                  </Link>
                  <Link
                    href="/"
                    className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                    onClick={closeSaveDialog}
                  >
                    Back to Browse
                  </Link>
                </div>
              </div>
            ) : videoGroupsForbidden ? (
              <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                {video.status === "published"
                  ? "Saving this video to playlists isn’t available yet."
                  : "Only the uploader can save this video to playlists."}
              </div>
            ) : myGroupsLoading || videoGroupsLoading ? (
              <div className="mt-4 space-y-2">
                <div className={cx("h-10", ui.skeleton)} />
                <div className={cx("h-10", ui.skeleton)} />
                <div className={cx("h-10", ui.skeleton)} />
              </div>
            ) : myGroupsError ? (
              <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                Couldn’t load your groups. {myGroupsError}
              </div>
            ) : myGroups.length === 0 ? (
              <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4">
                <div className="text-sm font-medium">No playlists yet</div>
                <div className="mt-1 text-sm text-muted-foreground">
                  Create a playlist to start saving videos.
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {groupEditBlocked ? (
                  <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                    Playlist saving is blocked for this video.
                  </div>
                ) : null}

                {recentGroups.length > 0 ? (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-muted-foreground">Recent</div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {recentGroups.map((g) => {
                        const checked = selectedGroupIds.has(g.groupId);
                        const busy = Boolean(groupBusyById[g.groupId]);
                        const disabled = !canEditGroups || busy;
                        const errorMsg = groupErrorById[g.groupId];
                        return (
                          <label
                            key={g.groupId}
                            className={cx(
                              "flex items-start gap-3 rounded-xl border border-border bg-surface-2 p-3",
                              disabled ? "opacity-70" : "hover:border-muted-foreground/40",
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={disabled}
                              className={ui.control.checkbox}
                              onChange={(e) => void toggleGroupMembership(g.groupId, e.target.checked)}
                            />
                            <span className="min-w-0">
                              <span className="flex items-center gap-2">
                                <span className="block truncate text-sm font-medium">{g.name}</span>
                                {busy ? (
                                  <span className="shrink-0 text-[11px] text-muted-foreground">Saving…</span>
                                ) : null}
                              </span>
                              {typeof g.videoCount === "number" ? (
                                <span className="block text-xs text-muted-foreground">
                                  {g.videoCount} videos
                                </span>
                              ) : null}
                              {errorMsg ? (
                                <span className="mt-1 block text-xs text-red-500">{errorMsg}</span>
                              ) : null}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="grid gap-2 sm:grid-cols-2">
                  {filteredGroupsWithoutRecents.length === 0 ? (
                    <div className="sm:col-span-2 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                      No playlists match “{groupsQuery.trim()}”.
                    </div>
                  ) : null}

                  {filteredGroupsWithoutRecents.map((g) => {
                    const checked = selectedGroupIds.has(g.groupId);
                    const busy = Boolean(groupBusyById[g.groupId]);
                    const disabled = !canEditGroups || busy;
                    const errorMsg = groupErrorById[g.groupId];
                    return (
                      <label
                        key={g.groupId}
                        className={cx(
                          "flex items-start gap-3 rounded-xl border border-border bg-surface-2 p-3",
                          disabled ? "opacity-70" : "hover:border-muted-foreground/40",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          className={ui.control.checkbox}
                          onChange={(e) => void toggleGroupMembership(g.groupId, e.target.checked)}
                        />
                        <span className="min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="block truncate text-sm font-medium">{g.name}</span>
                            {busy ? (
                              <span className="shrink-0 text-[11px] text-muted-foreground">Saving…</span>
                            ) : null}
                          </span>
                          {typeof g.videoCount === "number" ? (
                            <span className="block text-xs text-muted-foreground">
                              {g.videoCount} videos
                            </span>
                          ) : null}
                          {errorMsg ? (
                            <span className="mt-1 block text-xs text-red-500">{errorMsg}</span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {sleepTimerOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/40 p-4"
          role="presentation"
          onClick={closeSleepTimerDialog}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sleep timer"
            className="mx-auto w-full max-w-lg rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">Sleep timer</div>
              <button
                type="button"
                onClick={closeSleepTimerDialog}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Close
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
              <button
                type="button"
                onClick={clearSleepTimer}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Off
              </button>
              <button
                type="button"
                onClick={() => setSleepTimerEndOfVideo(videoId)}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                End of video
              </button>
              {[5, 10, 15, 30, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSleepTimerMinutes(m)}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  {m}m
                </button>
              ))}
            </div>

            <div className="mt-3 text-xs text-muted-foreground">
              {sleepTimer.mode === "off"
                ? "Off."
                : sleepTimer.mode === "end"
                  ? "Will stop at the end of this video (autoplay next disabled)."
                  : `Will stop in ${formatSeconds(
                      Math.max(0, Math.ceil((sleepRemainingMs ?? 0) / 1000)),
                    )} (autoplay next disabled).`}
            </div>
          </div>
        </div>
      ) : null}

      {abRepeatOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/40 p-4"
          role="presentation"
          onClick={closeAbRepeatDialog}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="A–B repeat"
            className="mx-auto w-full max-w-lg rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">A–B repeat</div>
              <button
                type="button"
                onClick={closeAbRepeatDialog}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Close
              </button>
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface-2 p-2">
                <div className="text-[11px] font-semibold text-muted-foreground">A</div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <div className="text-foreground">
                    {abRepeat.aSeconds == null ? "—" : formatSeconds(abRepeat.aSeconds)}
                  </div>
                  <button
                    type="button"
                    onClick={onSetAbRepeatA}
                    className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                  >
                    Use current
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface-2 p-2">
                <div className="text-[11px] font-semibold text-muted-foreground">B</div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <div className="text-foreground">
                    {abRepeat.bSeconds == null ? "—" : formatSeconds(abRepeat.bSeconds)}
                  </div>
                  <button
                    type="button"
                    onClick={onSetAbRepeatB}
                    className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
                  >
                    Use current
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={abRepeat.enabled}
                  className={ui.control.checkbox}
                  onChange={(e) => onToggleAbRepeat(e.target.checked)}
                />
                Loop A–B
              </label>

              <button
                type="button"
                onClick={onClearAbRepeat}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Clear
              </button>
            </div>

            <div className="mt-3 text-xs text-muted-foreground">
              Persists per device for this video.
            </div>
          </div>
        </div>
      ) : null}

      {reportOpen && reportBundleText ? (
        <div
          className="fixed inset-0 z-40 bg-black/40 p-4"
          role="presentation"
          onClick={closeReportDialog}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Debug bundle"
            className="mx-auto w-full max-w-3xl rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">Debug bundle</div>
              <button
                type="button"
                onClick={closeReportDialog}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Close
              </button>
            </div>

            <textarea
              ref={reportTextareaRef}
              value={reportBundleText}
              readOnly
              rows={10}
              className={cx(
                "mt-3 w-full resize-none rounded-xl border border-border bg-surface px-3 py-2 font-mono text-[11px] text-foreground",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              )}
            />

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div>Does not include auth tokens or secret headers.</div>
              <button
                type="button"
                onClick={() => void onReportProblem()}
                className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
              >
                Try copy again
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {captionStyleOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/40 p-4"
          role="presentation"
          onClick={closeCaptionStyleDialog}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Caption style"
            className="mx-auto w-full max-w-lg rounded-2xl border border-border bg-surface p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">Caption style</div>
              <button
                type="button"
                onClick={closeCaptionStyleDialog}
                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
              >
                Close
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <div className="text-[11px] font-semibold text-muted-foreground">Font size</div>
                <select
                  value={String(captionFontScale)}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n > 0) setCaptionFontScale(n);
                  }}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm, "w-full")}
                >
                  <option value="0.85">Small</option>
                  <option value="1">Default</option>
                  <option value="1.15">Large</option>
                  <option value="1.3">Extra large</option>
                </select>
              </label>

              <label className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-[11px] font-semibold text-muted-foreground">
                  <span>Background</span>
                  <span className="text-foreground">
                    {Math.round(Math.max(0, Math.min(1, captionBgOpacity)) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(Math.max(0, Math.min(1, captionBgOpacity)) * 100)}
                  onChange={(e) =>
                    setCaptionBgOpacity(Math.max(0, Math.min(1, Number(e.target.value) / 100)))
                  }
                  className="w-full"
                  aria-label="Caption background opacity"
                />
              </label>
            </div>

            <div className="mt-3 text-xs text-muted-foreground">
              Styling is best-effort and may vary by browser.
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
