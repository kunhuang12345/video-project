"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useToast } from "./ui/toast";
import { cx, ui } from "./ui/uiClasses";

const KEY_NATIVE_CONTROLS = "vedio.player.nativeControls.v1";
const KEY_VOLUME = "vedio.player.volume.v1";
const KEY_MUTED = "vedio.player.muted.v1";
const KEY_LOOP = "vedio.player.loop.v1";
const KEY_AUDIO_ONLY = "vedio.player.audioOnly.v1";
const AUDIO_ONLY_EVENT = "vedio.player.audioOnlyChange";

const UPDATE_THROTTLE_MS = 250;
const DOUBLE_CLICK_DELAY_MS = 220;
const STALL_THRESHOLD_MS = 6500;

const SHORTCUT_PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const SETTINGS_PLAYBACK_RATES = [0.25, 0.5, 1, 1.25, 1.5, 2] as const;

type VideoPlayerProps = {
  src: string;
  title?: string;
  poster?: string | null;
  variant?: "full" | "mini";
  playbackRate?: number;
  onPlaybackRateChange?: (nextRate: number) => void;
  videoRef?: React.MutableRefObject<HTMLVideoElement | null>;
  onVideoRefChange?: (node: HTMLVideoElement | null) => void;
  tracks?: Array<{
    src: string;
    language?: string;
    label?: string;
    kind?: "subtitles" | "captions";
    default?: boolean;
  }>;
  captionStyle?: {
    fontScale: number;
    textOpacity: number;
    backgroundOpacity: number;
  };
  captionsEnabled?: boolean;
  onCaptionsEnabledChange?: (enabled: boolean) => void;
  captionLanguage?: string | null;
  onCaptionLanguageChange?: (lang: string | null) => void;
  onCaptionStyleFontScaleChange?: (fontScale: number) => void;
  onCaptionStyleTextOpacityChange?: (opacity: number) => void;
  onCaptionStyleBackgroundOpacityChange?: (opacity: number) => void;
  onCaptionStyleReset?: () => void;
  storyboard?: {
    intervalSeconds: number;
    width: number;
    height: number;
    items: Array<{ t: number; url: string; expiresAt?: string | null }>;
  };
  chapters?: Array<{ seconds: number; title?: string }>;

  onLoadedMetadata?: () => void;
  onPlay?: () => void;
  onPause?: () => void;
  onEnded?: () => void;

  onRequestRetry?: () => Promise<void> | void;
};

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(1, n));
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  return el.isContentEditable;
}

function isModalOpen(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

function safeBoolFromStorage(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw === "1") return true;
    if (raw === "0") return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function safeNumberFromStorage(key: string, fallback: number): number {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return n;
  } catch {
    return fallback;
  }
}

function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function bufferedEnd(el: HTMLVideoElement): number {
  try {
    const ranges = el.buffered;
    let end = 0;
    for (let i = 0; i < ranges.length; i += 1) {
      end = Math.max(end, ranges.end(i));
    }
    return end;
  } catch {
    return 0;
  }
}

function PlayIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M8 5v14l12-7-12-7Z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M7 5h4v14H7V5Zm6 0h4v14h-4V5Z" fill="currentColor" />
    </svg>
  );
}

function VolumeIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M4 10v4h4l5 4V6L8 10H4Z"
        fill="currentColor"
      />
      <path
        d="M16 9.5a4 4 0 0 1 0 5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M18.5 7a7 7 0 0 1 0 10"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MutedIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M4 10v4h4l5 4V6L8 10H4Z" fill="currentColor" />
      <path
        d="M16 9l5 6M21 9l-5 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function FullscreenIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SettingsIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M19.4 15a7.7 7.7 0 0 0 .1-1 7.7 7.7 0 0 0-.1-1l2-1.5-2-3.5-2.4 1a8.3 8.3 0 0 0-1.7-1L15 3h-6l-.3 2.5a8.3 8.3 0 0 0-1.7 1l-2.4-1-2 3.5 2 1.5a7.7 7.7 0 0 0-.1 1 7.7 7.7 0 0 0 .1 1l-2 1.5 2 3.5 2.4-1a8.3 8.3 0 0 0 1.7 1L9 21h6l.3-2.5a8.3 8.3 0 0 0 1.7-1l2.4 1 2-3.5-2-1.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M9 6l6 6-6 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function NextChapterIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M4 6v12l10-6-10-6Z" fill="currentColor" />
      <path d="M18 6v12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function PrevChapterIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M20 6v12L10 12l10-6Z" fill="currentColor" />
      <path d="M6 6v12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export default function VideoPlayer(props: VideoPlayerProps) {
  const {
    src,
    title,
    poster,
    variant = "full",
    playbackRate,
    onPlaybackRateChange,
    videoRef,
    onVideoRefChange,
    tracks,
    captionStyle,
    captionsEnabled,
    onCaptionsEnabledChange,
    captionLanguage,
    onCaptionLanguageChange,
    onCaptionStyleFontScaleChange,
    onCaptionStyleTextOpacityChange,
    onCaptionStyleBackgroundOpacityChange,
    onCaptionStyleReset,
    storyboard,
    chapters,
    onLoadedMetadata,
    onPlay,
    onPause,
    onEnded,
    onRequestRetry,
  } = props;

  const { toast } = useToast();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const internalVideoRef = useRef<HTMLVideoElement | null>(null);

  const [nativeControls, setNativeControls] = useState(() =>
    safeBoolFromStorage(KEY_NATIVE_CONTROLS, false),
  );
  const [loop, setLoop] = useState(() => safeBoolFromStorage(KEY_LOOP, false));
  const [muted, setMuted] = useState(() => safeBoolFromStorage(KEY_MUTED, false));
  const [volume, setVolume] = useState(() =>
    clamp01(safeNumberFromStorage(KEY_VOLUME, 1)),
  );
  const [audioOnly, setAudioOnly] = useState(() =>
    safeBoolFromStorage(KEY_AUDIO_ONLY, false),
  );
  const audioOnlyRef = useRef(audioOnly);
  useEffect(() => {
    audioOnlyRef.current = audioOnly;
  }, [audioOnly]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsView, setSettingsView] = useState<"root" | "speed" | "captions">("root");
  const [statsOpen, setStatsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    if (!settingsOpen) setSettingsView("root");
  }, [settingsOpen]);

  const [pipSupported, setPipSupported] = useState(false);
  const [pipActive, setPipActive] = useState(false);

  const shortcutsDialogRef = useRef<HTMLDivElement | null>(null);
  const shortcutsCloseRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const bodyOverflowRef = useRef<string | null>(null);

  const [paused, setPaused] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedSeconds, setBufferedSeconds] = useState(0);

  const [hoverSeconds, setHoverSeconds] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const seekRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const [overlayReason, setOverlayReason] = useState<"error" | "stalled" | null>(
    null,
  );
  const [retryBusy, setRetryBusy] = useState(false);
  const retryInFlightRef = useRef<Promise<void> | null>(null);

  const stallTimerRef = useRef<number | null>(null);
  const stallProbeRef = useRef<{ at: number; t: number } | null>(null);

  const clickDelayRef = useRef<number | null>(null);

  const lastCommitAtRef = useRef(0);
  const commitTimerRef = useRef<number | null>(null);

  const applyVideoRef = useCallback(
    (node: HTMLVideoElement | null) => {
      internalVideoRef.current = node;
      if (videoRef) videoRef.current = node;
      onVideoRefChange?.(node);
    },
    [onVideoRefChange, videoRef],
  );

  useEffect(() => {
    const el = internalVideoRef.current;
    if (!el) return;

    const doc = document as Document & { pictureInPictureElement?: Element | null };
    const canRequest =
      typeof (
        el as HTMLVideoElement & { requestPictureInPicture?: () => Promise<void> }
      ).requestPictureInPicture === "function";
    setPipSupported(Boolean((doc as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled) && canRequest);

    const apply = () => setPipActive(Boolean(doc.pictureInPictureElement));
    apply();

    const onEnter = () => setPipActive(true);
    const onLeave = () => setPipActive(false);

    el.addEventListener("enterpictureinpicture", onEnter);
    el.addEventListener("leavepictureinpicture", onLeave);
    return () => {
      el.removeEventListener("enterpictureinpicture", onEnter);
      el.removeEventListener("leavepictureinpicture", onLeave);
    };
  }, [src]);

  const openShortcuts = useCallback(() => {
    setShortcutsOpen(true);
    setSettingsOpen(false);
    setStatsOpen(false);
  }, []);

  const closeShortcuts = useCallback(() => {
    setShortcutsOpen(false);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!shortcutsOpen) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;

    bodyOverflowRef.current = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    queueMicrotask(() => {
      shortcutsCloseRef.current?.focus();
    });

    return () => {
      document.body.style.overflow = bodyOverflowRef.current ?? "";
      bodyOverflowRef.current = null;

      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, [shortcutsOpen]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEY_NATIVE_CONTROLS, nativeControls ? "1" : "0");
    } catch {
      // ignore
    }
  }, [nativeControls]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEY_LOOP, loop ? "1" : "0");
    } catch {
      // ignore
    }
  }, [loop]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEY_AUDIO_ONLY, audioOnly ? "1" : "0");
      window.dispatchEvent(
        new CustomEvent(AUDIO_ONLY_EVENT, { detail: { enabled: audioOnly } }),
      );
    } catch {
      // ignore
    }
  }, [audioOnly]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const read = () => safeBoolFromStorage(KEY_AUDIO_ONLY, false);

    const apply = () => {
      const next = read();
      if (next === audioOnlyRef.current) return;
      setAudioOnly(next);
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY_AUDIO_ONLY) return;
      apply();
    };

    const onAudioOnlyChange = () => apply();

    window.addEventListener("storage", onStorage);
    window.addEventListener(AUDIO_ONLY_EVENT, onAudioOnlyChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(AUDIO_ONLY_EVENT, onAudioOnlyChange);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEY_MUTED, muted ? "1" : "0");
    } catch {
      // ignore
    }
  }, [muted]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEY_VOLUME, String(volume));
    } catch {
      // ignore
    }
  }, [volume]);

  useEffect(() => {
    setOverlayReason(null);
    setRetryBusy(false);
    retryInFlightRef.current = null;
    if (stallTimerRef.current != null) window.clearTimeout(stallTimerRef.current);
    stallTimerRef.current = null;
    stallProbeRef.current = null;
  }, [src]);

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current != null) window.clearTimeout(stallTimerRef.current);
    stallTimerRef.current = null;
    stallProbeRef.current = null;
  }, []);

  const scheduleStallOverlay = useCallback(() => {
    const el = internalVideoRef.current;
    if (!el) return;
    if (el.paused || el.seeking) return;
    if (stallTimerRef.current != null) return;

    stallProbeRef.current = { at: performance.now(), t: el.currentTime };
    stallTimerRef.current = window.setTimeout(() => {
      stallTimerRef.current = null;
      const video = internalVideoRef.current;
      const probe = stallProbeRef.current;
      stallProbeRef.current = null;
      if (!video || !probe) return;
      if (video.paused || video.seeking) return;

      const dt = performance.now() - probe.at;
      if (dt < STALL_THRESHOLD_MS - 25) return;

      const nowT = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      if (Math.abs(nowT - probe.t) < 0.01) {
        setOverlayReason((prev) => prev ?? "stalled");
      }
    }, STALL_THRESHOLD_MS);
  }, []);

  const readFromVideo = useCallback(() => {
    const el = internalVideoRef.current;
    if (!el) return;

    const now = performance.now();
    const since = now - lastCommitAtRef.current;
    const delay = since >= UPDATE_THROTTLE_MS ? 0 : UPDATE_THROTTLE_MS - since;

    if (commitTimerRef.current != null) return;
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null;
      lastCommitAtRef.current = performance.now();

      const video = internalVideoRef.current;
      if (!video) return;

      const nextDuration = Number.isFinite(video.duration) ? video.duration : 0;
      const nextTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const nextBuffered = nextDuration > 0 ? bufferedEnd(video) : 0;

      setPaused(video.paused);
      setCurrentTime(nextTime);
      setDuration(nextDuration);
      setBufferedSeconds(nextBuffered);
      setMuted(video.muted);
      setVolume(clamp01(video.volume));
    }, delay);
  }, []);

  useEffect(() => {
    const el = internalVideoRef.current;
    if (!el) return;

    el.loop = loop;
    el.muted = muted;
    el.volume = volume;
    if (typeof playbackRate === "number" && Number.isFinite(playbackRate) && playbackRate > 0) {
      el.playbackRate = playbackRate;
    }

    readFromVideo();
  }, [loop, muted, playbackRate, readFromVideo, src, volume]);

  useEffect(() => {
    const el = internalVideoRef.current;
    if (!el) return;

    const onTimeUpdate = () => readFromVideo();
    const onProgress = () => readFromVideo();
    const onPlayEvent = () => {
      clearStallTimer();
      setOverlayReason(null);
      readFromVideo();
      onPlay?.();
    };
    const onPauseEvent = () => {
      clearStallTimer();
      readFromVideo();
      onPause?.();
    };
    const onEndedEvent = () => {
      clearStallTimer();
      readFromVideo();
      onEnded?.();
    };
    const onLoadedMetadataEvent = () => {
      readFromVideo();
      onLoadedMetadata?.();
    };
    const onErrorEvent = () => {
      clearStallTimer();
      setOverlayReason("error");
      readFromVideo();
    };
    const onWaitingEvent = () => {
      scheduleStallOverlay();
      readFromVideo();
    };
    const onStalledEvent = () => {
      scheduleStallOverlay();
      readFromVideo();
    };
    const onPlayingEvent = () => {
      clearStallTimer();
      setOverlayReason(null);
      readFromVideo();
    };

    el.addEventListener("timeupdate", onTimeUpdate);
    el.addEventListener("progress", onProgress);
    el.addEventListener("play", onPlayEvent);
    el.addEventListener("pause", onPauseEvent);
    el.addEventListener("ended", onEndedEvent);
    el.addEventListener("loadedmetadata", onLoadedMetadataEvent);
    el.addEventListener("error", onErrorEvent);
    el.addEventListener("waiting", onWaitingEvent);
    el.addEventListener("stalled", onStalledEvent);
    el.addEventListener("playing", onPlayingEvent);

    return () => {
      el.removeEventListener("timeupdate", onTimeUpdate);
      el.removeEventListener("progress", onProgress);
      el.removeEventListener("play", onPlayEvent);
      el.removeEventListener("pause", onPauseEvent);
      el.removeEventListener("ended", onEndedEvent);
      el.removeEventListener("loadedmetadata", onLoadedMetadataEvent);
      el.removeEventListener("error", onErrorEvent);
      el.removeEventListener("waiting", onWaitingEvent);
      el.removeEventListener("stalled", onStalledEvent);
      el.removeEventListener("playing", onPlayingEvent);
    };
  }, [
    clearStallTimer,
    onEnded,
    onLoadedMetadata,
    onPause,
    onPlay,
    readFromVideo,
    scheduleStallOverlay,
  ]);

  useEffect(() => {
    return () => {
      if (commitTimerRef.current != null) window.clearTimeout(commitTimerRef.current);
      if (clickDelayRef.current != null) window.clearTimeout(clickDelayRef.current);
      if (stallTimerRef.current != null) window.clearTimeout(stallTimerRef.current);
    };
  }, []);

  const playedPct = useMemo(() => {
    if (!duration || duration <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((currentTime / duration) * 1000) / 10));
  }, [currentTime, duration]);

  const bufferedPct = useMemo(() => {
    if (!duration || duration <= 0) return 0;
    return Math.max(
      0,
      Math.min(100, Math.round((bufferedSeconds / duration) * 1000) / 10),
    );
  }, [bufferedSeconds, duration]);

  const hoverStoryboardItem = useMemo(() => {
    if (!storyboard) return null;
    if (hoverSeconds == null) return null;
    const interval = storyboard.intervalSeconds;
    if (!Number.isFinite(interval) || interval <= 0) return null;
    const idx = Math.max(0, Math.floor(hoverSeconds / interval));
    return storyboard.items[idx] ?? null;
  }, [hoverSeconds, storyboard]);

  const normalizedChapters = useMemo(() => {
    const raw = chapters ?? [];
    const seconds = raw
      .map((c) => (Number.isFinite(c.seconds) && c.seconds >= 0 ? c.seconds : null))
      .filter((n): n is number => n !== null)
      .sort((a, b) => a - b);

    const uniq: number[] = [];
    for (const s of seconds) {
      const t = Math.floor(s);
      if (uniq.length > 0 && uniq[uniq.length - 1] === t) continue;
      uniq.push(t);
    }
    return uniq;
  }, [chapters]);

  const normalizedChaptersRef = useRef<number[]>([]);
  useEffect(() => {
    normalizedChaptersRef.current = normalizedChapters;
  }, [normalizedChapters]);

  const activeChapterIndex = useMemo(() => {
    if (normalizedChapters.length < 2) return null;
    if (!Number.isFinite(currentTime) || currentTime < 0) return null;
    let idx = 0;
    for (let i = 0; i < normalizedChapters.length; i += 1) {
      if (currentTime + 0.0001 >= normalizedChapters[i]) idx = i;
      else break;
    }
    return idx;
  }, [currentTime, normalizedChapters]);

  const cueCssText = useMemo(() => {
    if (!captionStyle) return null;
    const fontScale = Number.isFinite(captionStyle.fontScale) ? captionStyle.fontScale : 1;
    const textOpacity =
      typeof captionStyle.textOpacity === "number" && Number.isFinite(captionStyle.textOpacity)
        ? clamp01(captionStyle.textOpacity)
        : 1;
    const backgroundOpacity = clamp01(captionStyle.backgroundOpacity);
    const pct = Math.round(Math.max(0.7, Math.min(1.8, fontScale)) * 100);

    return [
      `video[data-vedio-video="1"]::cue {`,
      `  font-size: ${pct}%;`,
      `  color: rgba(255, 255, 255, ${textOpacity.toFixed(2)});`,
      `  background-color: rgba(0, 0, 0, ${backgroundOpacity.toFixed(2)});`,
      `}`,
    ].join("\n");
  }, [captionStyle]);

  const togglePlay = useCallback(async () => {
    const el = internalVideoRef.current;
    if (!el) return;
    try {
      if (el.paused) await el.play();
      else el.pause();
    } catch (e) {
      toast({ variant: "error", title: "Playback failed.", description: String(e) });
    }
  }, [toast]);

  const seekTo = useCallback((seconds: number) => {
    const el = internalVideoRef.current;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    const safe = Math.max(0, Math.min(el.duration, seconds));
    el.currentTime = safe;
    readFromVideo();
  }, [readFromVideo]);

  const jumpChapter = useCallback(
    (direction: -1 | 1): boolean => {
      const video = internalVideoRef.current;
      if (!video) return false;

      const chapterSeconds = normalizedChaptersRef.current;
      if (chapterSeconds.length < 2) return false;

      let idx = 0;
      for (let i = 0; i < chapterSeconds.length; i += 1) {
        if (video.currentTime + 0.0001 >= chapterSeconds[i]) idx = i;
        else break;
      }

      const nextIdx = Math.max(0, Math.min(chapterSeconds.length - 1, idx + direction));
      if (nextIdx === idx) return false;

      seekTo(chapterSeconds[nextIdx]);
      toast({ variant: "info", title: direction > 0 ? "Next chapter" : "Previous chapter" });
      return true;
    },
    [seekTo, toast],
  );

  const onSeekPointer = useCallback(
    (clientX: number, commit: boolean) => {
      const el = internalVideoRef.current;
      const bar = seekRef.current;
      if (!el || !bar || !Number.isFinite(el.duration) || el.duration <= 0) return;

      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return;

      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const t = pct * el.duration;

      setHoverPct(pct * 100);
      setHoverSeconds(t);

      if (commit) seekTo(t);
    },
    [seekTo],
  );

  const onSeekPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (nativeControls) return;
      draggingRef.current = true;
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      onSeekPointer(e.clientX, true);
    },
    [nativeControls, onSeekPointer],
  );

  const onSeekPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onSeekPointer(e.clientX, draggingRef.current);
    },
    [onSeekPointer],
  );

  const onSeekPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }, []);

  const onSeekPointerLeave = useCallback(() => {
    if (draggingRef.current) return;
    setHoverPct(null);
    setHoverSeconds(null);
  }, []);

  const toggleMute = useCallback(() => {
    const el = internalVideoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    readFromVideo();
  }, [readFromVideo]);

  const setVolumePct = useCallback((pct: number) => {
    const el = internalVideoRef.current;
    if (!el) return;
    const next = clamp01(pct);
    el.volume = next;
    if (next > 0 && el.muted) el.muted = false;
    readFromVideo();
  }, [readFromVideo]);

  const toggleFullscreen = useCallback(async () => {
    const root = containerRef.current;
    if (!root) return;

    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await root.requestFullscreen();
      }
    } catch {
      // ignore
    }
  }, []);

  const togglePiP = useCallback(async () => {
    const el = internalVideoRef.current;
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
  }, [toast]);

  const setPlaybackRateTo = useCallback(
    (nextRate: number) => {
      if (!Number.isFinite(nextRate) || nextRate <= 0) return;
      const el = internalVideoRef.current;
      if (el) el.playbackRate = nextRate;
      onPlaybackRateChange?.(nextRate);
      readFromVideo();
    },
    [onPlaybackRateChange, readFromVideo],
  );

  const stepPlaybackRate = useCallback(
    (direction: -1 | 1) => {
      const el = internalVideoRef.current;
      if (!el) return;

      const current =
        typeof playbackRate === "number" && Number.isFinite(playbackRate) && playbackRate > 0
          ? playbackRate
          : el.playbackRate;

      const rates = SHORTCUT_PLAYBACK_RATES;

      let idx = rates.findIndex((rate) => Math.abs(rate - current) < 0.001);
      if (idx < 0) {
        let best = Infinity;
        for (let i = 0; i < rates.length; i += 1) {
          const d = Math.abs(rates[i] - current);
          if (d < best) {
            best = d;
            idx = i;
          }
        }
      }

      const nextIdx = Math.max(0, Math.min(rates.length - 1, idx + direction));
      const next = rates[nextIdx];
      if (Math.abs(next - current) < 0.001) return;

      setPlaybackRateTo(next);
      toast({ variant: "info", title: `Speed ${next}×` });
    },
    [playbackRate, setPlaybackRateTo, toast],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (shortcutsOpen) return;
      if (isEditableTarget(e.target)) return;
      if (isModalOpen()) return;

      if (e.key === "?") {
        e.preventDefault();
        openShortcuts();
        return;
      }

      const video = internalVideoRef.current;
      if (!video) return;

      if (e.shiftKey && e.code === "Period") {
        e.preventDefault();
        stepPlaybackRate(1);
        return;
      }

      if (e.shiftKey && e.code === "Comma") {
        e.preventDefault();
        stepPlaybackRate(-1);
        return;
      }

      const keyLower = e.key.toLowerCase();
      if (e.shiftKey && (keyLower === "n" || keyLower === "p")) {
        const didJump = jumpChapter(keyLower === "n" ? 1 : -1);
        if (didJump) e.preventDefault();
        return;
      }

      if (e.key.length === 1 && e.key >= "0" && e.key <= "9") {
        if (!Number.isFinite(video.duration) || video.duration <= 0) return;
        const pct = Number(e.key) / 10;
        e.preventDefault();
        seekTo(video.duration * pct);
        return;
      }

      if (keyLower === "k") {
        e.preventDefault();
        void togglePlay();
        return;
      }

      if (keyLower === "j") {
        e.preventDefault();
        seekTo(video.currentTime - 10);
        toast({ variant: "info", title: "⟲ 10s" });
        return;
      }

      if (keyLower === "l") {
        e.preventDefault();
        seekTo(video.currentTime + 10);
        toast({ variant: "info", title: "10s ⟳" });
        return;
      }

      if (keyLower === "m") {
        e.preventDefault();
        toggleMute();
        return;
      }

      if (keyLower === "f") {
        e.preventDefault();
        void toggleFullscreen();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    jumpChapter,
    openShortcuts,
    seekTo,
    shortcutsOpen,
    stepPlaybackRate,
    toast,
    toggleFullscreen,
    toggleMute,
    togglePlay,
  ]);

  const takeScreenshot = useCallback(async () => {
    const el = internalVideoRef.current;
    if (!el) return;
    if (!el.videoWidth || !el.videoHeight) {
      toast({ variant: "error", title: "Screenshot unavailable.", description: "Video not ready." });
      return;
    }

    try {
      const canvas = document.createElement("canvas");
      canvas.width = el.videoWidth;
      canvas.height = el.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas not supported");
      ctx.drawImage(el, 0, 0);

      const blob: Blob | null = await new Promise((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png"),
      );
      if (!blob) throw new Error("Screenshot failed");

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `reelnook-screenshot-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast({ variant: "success", title: "Screenshot saved." });
    } catch (e) {
      toast({
        variant: "error",
        title: "Screenshot failed.",
        description: (e as Error).message || "Canvas draw failed (possibly CORS).",
      });
    }
  }, [toast]);

  const onVideoClick = useCallback(() => {
    if (nativeControls) return;
    if (clickDelayRef.current != null) window.clearTimeout(clickDelayRef.current);
    clickDelayRef.current = window.setTimeout(() => {
      clickDelayRef.current = null;
      void togglePlay();
    }, DOUBLE_CLICK_DELAY_MS);
  }, [nativeControls, togglePlay]);

  const onVideoDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (nativeControls) return;
      if (clickDelayRef.current != null) window.clearTimeout(clickDelayRef.current);
      clickDelayRef.current = null;

      const el = internalVideoRef.current;
      if (!el) return;

      const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
      if (rect.width <= 0) return;
      const x = e.clientX - rect.left;
      const third = rect.width / 3;

      if (x < third) {
        seekTo(el.currentTime - 10);
        toast({ variant: "info", title: "⟲ 10s" });
        return;
      }
      if (x > third * 2) {
        seekTo(el.currentTime + 10);
        toast({ variant: "info", title: "10s ⟳" });
        return;
      }

      void toggleFullscreen();
    },
    [nativeControls, seekTo, toast, toggleFullscreen],
  );

  const onRetry = useCallback(async () => {
    if (!onRequestRetry) return;
    if (retryBusy) return;
    if (retryInFlightRef.current) return;

    const p = (async () => {
      try {
        setRetryBusy(true);
        setOverlayReason(null);
        await onRequestRetry();
      } catch (e) {
        toast({ variant: "error", title: "Retry failed.", description: String(e) });
        setOverlayReason("error");
      } finally {
        setRetryBusy(false);
        retryInFlightRef.current = null;
      }
    })();

    retryInFlightRef.current = p;
    await p;
  }, [onRequestRetry, retryBusy, toast]);

  const stats = useMemo(() => {
    void bufferedSeconds;
    const el = internalVideoRef.current;
    if (!el) return null;

    const parts: string[] = [];
    try {
      const ranges = el.buffered;
      const segments: string[] = [];
      for (let i = 0; i < ranges.length; i += 1) {
        segments.push(`${formatSeconds(ranges.start(i))}–${formatSeconds(ranges.end(i))}`);
      }
      parts.push(segments.length ? segments.join(", ") : "—");
    } catch {
      parts.push("—");
    }

    return {
      rate: playbackRate ?? el.playbackRate,
      readyState: el.readyState,
      networkState: el.networkState,
      videoWidth: el.videoWidth,
      videoHeight: el.videoHeight,
      bufferedText: parts[0],
    };
  }, [bufferedSeconds, playbackRate]);

  return (
    <div
      ref={containerRef}
      className={cx("relative w-full select-none", variant === "mini" ? "text-[13px]" : null)}
    >
      <div
        className="relative"
        role={nativeControls ? undefined : "button"}
        tabIndex={nativeControls ? -1 : 0}
        aria-label={nativeControls ? undefined : title ? `Play ${title}` : "Play video"}
        onClick={onVideoClick}
        onDoubleClick={onVideoDoubleClick}
        onKeyDown={(e) => {
          if (nativeControls) return;
          if (e.currentTarget !== e.target) return;
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            void togglePlay();
            return;
          }

          const el = internalVideoRef.current;
          if (!el) return;

          if (e.key === "ArrowLeft") {
            e.preventDefault();
            seekTo(el.currentTime - 5);
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            seekTo(el.currentTime + 5);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setVolumePct(el.volume + 0.05);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setVolumePct(el.volume - 0.05);
          }
        }}
      >
        {cueCssText ? <style>{cueCssText}</style> : null}
        <video
          ref={applyVideoRef}
          key={src}
          controls={nativeControls}
          crossOrigin="anonymous"
          playsInline
          preload="metadata"
          className={cx("aspect-video w-full", audioOnly ? "opacity-0" : null)}
          data-vedio-video="1"
          src={src}
          poster={poster ?? undefined}
        >
          {(tracks ?? []).map((t) => (
            <track
              key={`${t.kind ?? "subtitles"}:${t.language ?? ""}:${t.label ?? ""}:${t.src}`}
              kind={t.kind ?? "subtitles"}
              src={t.src}
              srcLang={t.language}
              label={t.label ?? t.language ?? "Captions"}
              default={t.default}
            />
          ))}
        </video>

        {!nativeControls ? (
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/0" />
        ) : null}

        {audioOnly ? (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="rounded-2xl border border-white/10 bg-black/70 px-4 py-3 text-center text-xs text-white shadow-sm backdrop-blur">
              <div className="font-semibold">Audio-only</div>
              <div className="mt-0.5 text-white/70">Video is hidden to save power.</div>
            </div>
          </div>
        ) : null}

        {!nativeControls && paused ? (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="grid size-16 place-items-center rounded-full bg-black/60 text-white shadow-sm backdrop-blur">
              <PlayIcon className="ml-1 size-7" />
            </div>
          </div>
        ) : null}

        {overlayReason ? (
          <div className="absolute inset-0 grid place-items-center bg-black/60 p-6">
            <div className="w-full max-w-sm space-y-3 rounded-2xl border border-border bg-surface/95 p-4 text-foreground shadow-sm backdrop-blur">
              <div className="text-sm font-semibold">
                {overlayReason === "stalled" ? "Buffering" : "Playback problem"}
              </div>
              <div className="text-xs text-muted-foreground">
                {overlayReason === "stalled"
                  ? "Playback stalled. You can retry refreshing the playback link."
                  : "Try refreshing the playback link. If it still fails, the format/codec may be unsupported in this browser — re-upload as MP4."}{" "}
                No auto-retries.
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void onRetry()}
                  disabled={!onRequestRetry || retryBusy}
                  className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                >
                  {retryBusy ? "Retrying…" : "Retry"}
                </button>
                <button
                  type="button"
                  onClick={() => setOverlayReason(null)}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {!nativeControls ? (
          <div className="absolute inset-x-0 bottom-0 p-3 text-white">
            <div className="space-y-2">
              <div
                ref={seekRef}
                className="relative h-3 w-full cursor-pointer rounded-full"
                onPointerDown={onSeekPointerDown}
                onPointerMove={onSeekPointerMove}
                onPointerUp={onSeekPointerUp}
                onPointerCancel={onSeekPointerUp}
                onPointerLeave={onSeekPointerLeave}
              >
                <div className="absolute inset-y-0 left-0 right-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/20" />
                <div
                  className="absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/35"
                  style={{ width: `${bufferedPct}%` }}
                />
                <div
                  className="absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-accent"
                  style={{ width: `${playedPct}%` }}
                />
                <div
                  className="absolute top-1/2 size-3 -translate-y-1/2 rounded-full bg-white shadow"
                  style={{ left: `calc(${playedPct}% - 0.375rem)` }}
                />

                {hoverSeconds != null && hoverPct != null ? (
                  <div
                    className={cx(
                      "pointer-events-none absolute",
                      hoverStoryboardItem ? "-top-28" : "-top-8",
                    )}
                    style={{ left: `calc(${hoverPct}% - 1.5rem)` }}
                  >
                    <div className="w-40 overflow-hidden rounded-lg bg-black/80 text-[11px] font-medium text-white shadow-sm">
	                      {hoverStoryboardItem ? (
	                        // eslint-disable-next-line @next/next/no-img-element
	                        <img
	                          src={hoverStoryboardItem.url}
	                          alt=""
	                          className="block aspect-video w-full object-cover"
                          width={storyboard?.width ?? 160}
                          height={storyboard?.height ?? 90}
                          decoding="async"
                          referrerPolicy="no-referrer"
                          draggable={false}
                        />
                      ) : null}
                      <div className="px-2 py-1">{formatSeconds(hoverSeconds)}</div>
                    </div>
                  </div>
                ) : null}

                {duration > 0 && normalizedChapters.length >= 2 ? (
                  <>
                    {normalizedChapters.map((s, idx) => {
                      if (s <= 0 || s >= duration) return null;
                      const pct = Math.max(0, Math.min(100, (s / duration) * 100));
                      const active = activeChapterIndex === idx;
                      return (
                        <button
                          key={s}
                          type="button"
                          title={`Chapter at ${formatSeconds(s)}`}
                          aria-label={`Chapter at ${formatSeconds(s)}`}
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            seekTo(s);
                          }}
                          className={cx(
                            "absolute top-1/2 h-3 w-1 -translate-y-1/2 rounded-full",
                            active ? "bg-white" : "bg-white/50 hover:bg-white/80",
                            "pointer-events-auto",
                          )}
                          style={{ left: `calc(${pct}% - 0.125rem)` }}
                        />
                      );
                    })}
                  </>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void togglePlay()}
                    className={cx(
                      ui.button.base,
                      ui.button.ghost,
                      "pointer-events-auto text-white hover:bg-white/10",
                      "size-10 p-0",
                    )}
                    aria-label={paused ? "Play" : "Pause"}
                    title="Play / pause (k)"
                  >
                    {paused ? <PlayIcon className="size-5" /> : <PauseIcon className="size-5" />}
                  </button>

                  {normalizedChapters.length >= 2 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => jumpChapter(-1)}
                        disabled={activeChapterIndex == null || activeChapterIndex <= 0}
                        className={cx(
                          ui.button.base,
                          ui.button.ghost,
                          "pointer-events-auto text-white hover:bg-white/10",
                          "size-10 p-0",
                        )}
                        aria-label="Previous chapter"
                        title="Previous chapter (Shift+p)"
                      >
                        <PrevChapterIcon className="size-5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => jumpChapter(1)}
                        disabled={
                          activeChapterIndex == null ||
                          activeChapterIndex >= normalizedChapters.length - 1
                        }
                        className={cx(
                          ui.button.base,
                          ui.button.ghost,
                          "pointer-events-auto text-white hover:bg-white/10",
                          "size-10 p-0",
                        )}
                        aria-label="Next chapter"
                        title="Next chapter (Shift+n)"
                      >
                        <NextChapterIcon className="size-5" />
                      </button>
                    </>
                  ) : null}

                  <div className="text-xs tabular-nums text-white/90">
                    {formatSeconds(currentTime)} / {duration ? formatSeconds(duration) : "—"}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleMute}
                    className={cx(
                      ui.button.base,
                      ui.button.ghost,
                      "pointer-events-auto text-white hover:bg-white/10",
                      "size-10 p-0",
                    )}
                    aria-label={muted ? "Unmute" : "Mute"}
                    title="Mute (m)"
                  >
                    {muted || volume === 0 ? (
                      <MutedIcon className="size-5" />
                    ) : (
                      <VolumeIcon className="size-5" />
                    )}
                  </button>

                  <div className="pointer-events-auto w-24">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(volume * 100)}
                      onChange={(e) => setVolumePct(Number(e.target.value) / 100)}
                      className="w-full"
                      aria-label="Volume"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setSettingsOpen((v) => !v)}
                    className={cx(
                      ui.button.base,
                      ui.button.ghost,
                      "pointer-events-auto text-white hover:bg-white/10",
                      "size-10 p-0",
                    )}
                    aria-label="Settings"
                    title="Settings"
                  >
                    <SettingsIcon className="size-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    className={cx(
                      ui.button.base,
                      ui.button.ghost,
                      "pointer-events-auto text-white hover:bg-white/10",
                      "size-10 p-0",
                    )}
                    aria-label="Fullscreen"
                    title="Fullscreen (f)"
                  >
                    <FullscreenIcon className="size-5" />
                  </button>
                </div>
              </div>
            </div>

            {settingsOpen ? (
              <div className="pointer-events-auto absolute bottom-16 right-3 w-72 overflow-hidden rounded-2xl border border-border bg-surface/95 p-2 text-foreground shadow-lg backdrop-blur">
                {settingsView === "root" ? (
                  <>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setSettingsView("speed")}
                    >
                      <span>Playback speed</span>
                      <span className="text-xs text-muted-foreground">
                        {Number.isFinite(playbackRate ?? NaN) ? `${playbackRate}×` : "1×"}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                      onClick={() => setSettingsView("captions")}
                      disabled={!tracks || tracks.length === 0}
                    >
                      <span>Captions</span>
                      <span className="text-xs text-muted-foreground">
                        {tracks && tracks.length > 0 ? (captionsEnabled ? "On" : "Off") : "None"}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                      onClick={() => void togglePiP()}
                      disabled={!pipSupported}
                    >
                      <span>Picture-in-Picture</span>
                      <span className="text-xs text-muted-foreground">{pipActive ? "On" : "Off"}</span>
                    </button>

                    <div className="my-1 h-px bg-border" />

                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setNativeControls((v) => !v)}
                    >
                      <span>Use native controls</span>
                      <span className="text-xs text-muted-foreground">
                        {nativeControls ? "On" : "Off"}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setStatsOpen((v) => !v)}
                    >
                      <span>Stats for nerds</span>
                      <ChevronIcon className={cx("size-4 transition", statsOpen ? "rotate-90" : "")} />
                    </button>

                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setAudioOnly((v) => !v)}
                    >
                      <span>Audio-only</span>
                      <span className="text-xs text-muted-foreground">{audioOnly ? "On" : "Off"}</span>
                    </button>

                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setLoop((v) => !v)}
                    >
                      <span>Loop</span>
                      <span className="text-xs text-muted-foreground">{loop ? "On" : "Off"}</span>
                    </button>

                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={openShortcuts}
                    >
                      <span>Keyboard shortcuts</span>
                      <span className="text-xs text-muted-foreground">?</span>
                    </button>

                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => void takeScreenshot()}
                    >
                      <span>Screenshot</span>
                      <span className="text-xs text-muted-foreground">PNG</span>
                    </button>
                  </>
                ) : settingsView === "speed" ? (
                  <div className="space-y-1">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setSettingsView("root")}
                    >
                      <span>← Playback speed</span>
                      <span className="text-xs font-normal text-muted-foreground">
                        {Number.isFinite(playbackRate ?? NaN) ? `${playbackRate}×` : "1×"}
                      </span>
                    </button>

                    {SETTINGS_PLAYBACK_RATES.map((rate) => {
                      const active = Math.abs((playbackRate ?? 1) - rate) < 0.001;
                      return (
                        <button
                          key={rate}
                          type="button"
                          className={cx(
                            "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition",
                            active ? "bg-surface-2" : "hover:bg-surface-2",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          )}
                          onClick={() => setPlaybackRateTo(rate)}
                        >
                          <span>{rate}×</span>
                          <span className="text-xs text-muted-foreground">{active ? "Current" : ""}</span>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setPlaybackRateTo(1)}
                    >
                      <span>Reset speed</span>
                      <span className="text-xs text-muted-foreground">1×</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setSettingsView("root")}
                    >
                      <span>← Captions</span>
                      <span className="text-xs font-normal text-muted-foreground">
                        {captionsEnabled ? "On" : "Off"}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                      onClick={() => onCaptionsEnabledChange?.(!captionsEnabled)}
                      disabled={!onCaptionsEnabledChange}
                    >
                      <span>Enable captions</span>
                      <span className="text-xs text-muted-foreground">{captionsEnabled ? "On" : "Off"}</span>
                    </button>

                    {tracks && tracks.length > 0 ? (
                      <label className="block space-y-1 px-3">
                        <div className="text-[11px] font-semibold text-muted-foreground">Language</div>
                        <select
                          value={(captionLanguage ?? "").trim()}
                          onChange={(e) => onCaptionLanguageChange?.(e.target.value ? e.target.value : null)}
                          disabled={!onCaptionLanguageChange}
                          className={cx(
                            ui.button.base,
                            ui.button.secondary,
                            ui.button.sm,
                            "w-full",
                            !onCaptionLanguageChange ? "opacity-60" : null,
                          )}
                        >
                          <option value="">Auto</option>
                          {tracks.map((t) => (
                            <option
                              key={`${t.src}:${t.language ?? ""}:${t.label ?? ""}`}
                              value={(t.language ?? "").trim()}
                              disabled={!t.language}
                            >
                              {(t.label ?? t.language ?? "Unknown").trim()}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}

                    <div className="grid gap-3 px-3">
                      <label className="space-y-1">
                        <div className="text-[11px] font-semibold text-muted-foreground">Font size</div>
                        <select
                          value={String(captionStyle?.fontScale ?? 1)}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            if (Number.isFinite(n) && n > 0) onCaptionStyleFontScaleChange?.(n);
                          }}
                          disabled={!onCaptionStyleFontScaleChange}
                          className={cx(
                            ui.button.base,
                            ui.button.secondary,
                            ui.button.sm,
                            "w-full",
                            !onCaptionStyleFontScaleChange ? "opacity-60" : null,
                          )}
                        >
                          <option value="0.85">Small</option>
                          <option value="1">Default</option>
                          <option value="1.15">Large</option>
                          <option value="1.3">Extra large</option>
                        </select>
                      </label>

                      <label className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2 text-[11px] font-semibold text-muted-foreground">
                          <span>Text opacity</span>
                          <span className="text-foreground">
                            {Math.round(clamp01(captionStyle?.textOpacity ?? 1) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(clamp01(captionStyle?.textOpacity ?? 1) * 100)}
                          onChange={(e) =>
                            onCaptionStyleTextOpacityChange?.(
                              Math.max(0, Math.min(1, Number(e.target.value) / 100)),
                            )
                          }
                          disabled={!onCaptionStyleTextOpacityChange}
                          className={cx("w-full", !onCaptionStyleTextOpacityChange ? "opacity-60" : null)}
                          aria-label="Caption text opacity"
                        />
                      </label>

                      <label className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2 text-[11px] font-semibold text-muted-foreground">
                          <span>Background</span>
                          <span className="text-foreground">
                            {Math.round(clamp01(captionStyle?.backgroundOpacity ?? 0.6) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(clamp01(captionStyle?.backgroundOpacity ?? 0.6) * 100)}
                          onChange={(e) =>
                            onCaptionStyleBackgroundOpacityChange?.(
                              Math.max(0, Math.min(1, Number(e.target.value) / 100)),
                            )
                          }
                          disabled={!onCaptionStyleBackgroundOpacityChange}
                          className={cx("w-full", !onCaptionStyleBackgroundOpacityChange ? "opacity-60" : null)}
                          aria-label="Caption background opacity"
                        />
                      </label>

                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                        onClick={() => {
                          if (onCaptionStyleReset) {
                            onCaptionStyleReset();
                            return;
                          }
                          onCaptionStyleFontScaleChange?.(1);
                          onCaptionStyleTextOpacityChange?.(1);
                          onCaptionStyleBackgroundOpacityChange?.(0.6);
                        }}
                        disabled={
                          !onCaptionStyleReset &&
                          !onCaptionStyleFontScaleChange &&
                          !onCaptionStyleTextOpacityChange &&
                          !onCaptionStyleBackgroundOpacityChange
                        }
                      >
                        <span>Reset appearance</span>
                        <span className="text-xs text-muted-foreground">Default</span>
                      </button>
                    </div>

                    <div className="px-3 text-[11px] text-muted-foreground">
                      Styling is best-effort and may vary by browser.
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {statsOpen && stats ? (
              <div className="pointer-events-none absolute left-3 top-3 max-w-[min(520px,calc(100%-1.5rem))] rounded-2xl border border-border bg-black/70 p-3 text-[11px] text-white shadow-sm backdrop-blur">
                <div className="grid gap-1">
                  <div className="flex justify-between gap-4">
                    <span className="text-white/70">Time</span>
                    <span className="tabular-nums">
                      {formatSeconds(currentTime)} / {duration ? formatSeconds(duration) : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-white/70">Rate</span>
                    <span className="tabular-nums">{stats.rate}×</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-white/70">Muted / Vol</span>
                    <span className="tabular-nums">
                      {muted ? "yes" : "no"} / {Math.round(volume * 100)}%
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-white/70">Buffered</span>
                    <span className="tabular-nums">
                      {formatSeconds(bufferedSeconds)} ({bufferedPct}%)
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-white/70">Ranges</span>
                    <span className="text-right">{stats.bufferedText}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-white/70">Video</span>
                    <span className="tabular-nums">
                      {stats.videoWidth}×{stats.videoHeight}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-white/70">Ready / Network</span>
                    <span className="tabular-nums">
                      {stats.readyState} / {stats.networkState}
                    </span>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {shortcutsOpen ? (
        <div
          className="fixed inset-0 z-50 overflow-auto bg-black/50 p-4"
          role="presentation"
          onMouseDown={closeShortcuts}
        >
          <div
            ref={shortcutsDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="video-player-shortcuts-title"
            tabIndex={-1}
            className="mx-auto w-full max-w-xl rounded-2xl border border-border bg-surface p-5 text-foreground shadow-2xl"
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                closeShortcuts();
                return;
              }

              if (e.key !== "Tab") return;
              const root = shortcutsDialogRef.current;
              if (!root) return;

              const focusables = Array.from(
                root.querySelectorAll<HTMLElement>(
                  [
                    'a[href]',
                    'button:not([disabled])',
                    'input:not([disabled])',
                    'select:not([disabled])',
                    'textarea:not([disabled])',
                    '[tabindex]:not([tabindex="-1"])',
                  ].join(","),
                ),
              ).filter((el) => el.getClientRects().length > 0);

              if (focusables.length === 0) {
                e.preventDefault();
                return;
              }

              const first = focusables[0];
              const last = focusables[focusables.length - 1];
              const active = document.activeElement as HTMLElement | null;

              if (e.shiftKey) {
                if (active === first || active === root) {
                  e.preventDefault();
                  last.focus();
                }
                return;
              }

              if (active === last) {
                e.preventDefault();
                first.focus();
              }
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div id="video-player-shortcuts-title" className="text-lg font-semibold tracking-tight">
                  Keyboard shortcuts
                </div>
                <div className="text-sm text-muted-foreground">
                  Works on Watch when you’re not typing in an input.
                </div>
              </div>
              <button
                ref={shortcutsCloseRef}
                type="button"
                onClick={closeShortcuts}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                Close
              </button>
            </div>

            <div className="mt-5 grid gap-4 text-sm">
              <div className="rounded-2xl border border-border bg-surface-2 p-4">
                <div className="text-xs font-semibold text-muted-foreground">Playback</div>
                <div className="mt-3 grid gap-2">
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">k</span>
                    <span>Play / pause</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">j</span>
                    <span>Seek back 10s</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">l</span>
                    <span>Seek forward 10s</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">0–9</span>
                    <span>Seek to 0%–90%</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">Shift+,</span>
                    <span>Speed down</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">Shift+.</span>
                    <span>Speed up</span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-surface-2 p-4">
                <div className="text-xs font-semibold text-muted-foreground">Chapters</div>
                <div className="mt-3 grid gap-2">
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">Shift+n</span>
                    <span>Next chapter</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">Shift+p</span>
                    <span>Previous chapter</span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-surface-2 p-4">
                <div className="text-xs font-semibold text-muted-foreground">Sound & screen</div>
                <div className="mt-3 grid gap-2">
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">m</span>
                    <span>Mute</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">f</span>
                    <span>Fullscreen</span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-surface-2 p-4">
                <div className="text-xs font-semibold text-muted-foreground">Help</div>
                <div className="mt-3 grid gap-2">
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">?</span>
                    <span>Open this panel</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono">Esc</span>
                    <span>Close</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
