"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useToast } from "./ui/toast";
import { cx, ui } from "./ui/uiClasses";

const KEY_NATIVE_CONTROLS = "vedio.player.nativeControls.v1";
const KEY_VOLUME = "vedio.player.volume.v1";
const KEY_MUTED = "vedio.player.muted.v1";
const KEY_LOOP = "vedio.player.loop.v1";

const UPDATE_THROTTLE_MS = 250;
const DOUBLE_CLICK_DELAY_MS = 220;
const STALL_THRESHOLD_MS = 6500;

type VideoPlayerProps = {
  src: string;
  title?: string;
  poster?: string | null;
  playbackRate?: number;
  videoRef?: React.MutableRefObject<HTMLVideoElement | null>;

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

export default function VideoPlayer(props: VideoPlayerProps) {
  const {
    src,
    title,
    poster,
    playbackRate,
    videoRef,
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);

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
    },
    [videoRef],
  );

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

  const toggleLoop = useCallback(() => {
    const el = internalVideoRef.current;
    if (!el) return;
    el.loop = !el.loop;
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
      rate: el.playbackRate,
      readyState: el.readyState,
      networkState: el.networkState,
      videoWidth: el.videoWidth,
      videoHeight: el.videoHeight,
      bufferedText: parts[0],
    };
  }, [bufferedSeconds, currentTime, muted, paused, volume]);

  return (
    <div ref={containerRef} className="relative w-full select-none">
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
        <video
          ref={applyVideoRef}
          key={src}
          controls={nativeControls}
          playsInline
          preload="metadata"
          className="aspect-video w-full"
          src={src}
          poster={poster ?? undefined}
        />

        {!nativeControls ? (
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/0" />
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
                  : "Try refreshing the playback link."}{" "}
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
                    className="pointer-events-none absolute -top-8"
                    style={{ left: `calc(${hoverPct}% - 1.5rem)` }}
                  >
                    <div className="rounded-lg bg-black/80 px-2 py-1 text-[11px] font-medium text-white">
                      {formatSeconds(hoverSeconds)}
                    </div>
                  </div>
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
                  >
                    {paused ? <PlayIcon className="size-5" /> : <PauseIcon className="size-5" />}
                  </button>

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
                  >
                    <FullscreenIcon className="size-5" />
                  </button>
                </div>
              </div>
            </div>

            {settingsOpen ? (
              <div className="pointer-events-auto absolute bottom-16 right-3 w-64 overflow-hidden rounded-2xl border border-border bg-surface/95 p-2 text-foreground shadow-lg backdrop-blur">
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
                  onClick={() => setLoop((v) => !v)}
                >
                  <span>Loop</span>
                  <span className="text-xs text-muted-foreground">{loop ? "On" : "Off"}</span>
                </button>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => void takeScreenshot()}
                >
                  <span>Screenshot</span>
                  <span className="text-xs text-muted-foreground">PNG</span>
                </button>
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
    </div>
  );
}
