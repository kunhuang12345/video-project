"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { createPortal } from "react-dom";

import VideoPlayer from "./VideoPlayer";
import { cx, ui } from "./ui/uiClasses";
import { apiPath } from "@/lib/apiBasePath";

const KEY_SLEEP_TIMER = "vedio.player.sleepTimer.v1";
const KEY_AB_REPEAT_PREFIX = "vedio.player.abRepeat.v1:";

type SleepTimerState =
  | { mode: "off" }
  | { mode: "minutes"; endsAtMs: number; minutes: number }
  | { mode: "end"; videoId: string };

type AbRepeatState = {
  enabled: boolean;
  aSeconds: number | null;
  bSeconds: number | null;
};

type ActivePlayerConfig = {
  videoId: string;
  watchPath: string;
  src: string;
  authHeader?: string | null;
  playbackExpiresAt?: string | null;
  autoplayNextEnabled?: boolean;
  nextVideoPath?: string | null;
  title?: string;
  poster?: string | null;
  playbackRate?: number;
  captionStyle?: { fontScale: number; textOpacity: number; backgroundOpacity: number };
  captionsEnabled?: boolean;
  onCaptionsEnabledChange?: (enabled: boolean) => void;
  captionLanguage?: string | null;
  onCaptionLanguageChange?: (lang: string | null) => void;
  onCaptionStyleFontScaleChange?: (fontScale: number) => void;
  onCaptionStyleTextOpacityChange?: (opacity: number) => void;
  onCaptionStyleBackgroundOpacityChange?: (opacity: number) => void;
  onCaptionStyleReset?: () => void;
  tracks?: Array<{
    src: string;
    language?: string;
    label?: string;
    kind?: "subtitles" | "captions";
    default?: boolean;
  }>;
  storyboard?: {
    intervalSeconds: number;
    width: number;
    height: number;
    items: Array<{ t: number; url: string; expiresAt?: string | null }>;
  };
  chapters?: Array<{ seconds: number; title?: string }>;

  onPlaybackRateChange?: (nextRate: number) => void;
  onLoadedMetadata?: () => void;
  onPlay?: () => void;
  onPause?: () => void;
  onEnded?: () => void;
  onRequestRetry?: () => Promise<void> | void;
};

type GlobalMiniPlayerContextValue = {
  videoRef: MutableRefObject<HTMLVideoElement | null>;
  videoEpoch: number;
  active: ActivePlayerConfig | null;
  miniEnabled: boolean;
  setMiniEnabled: (enabled: boolean) => void;
  setActive: (next: ActivePlayerConfig | null) => void;
  setDockTarget: (node: HTMLDivElement | null) => void;
  clearWatchHandlers: () => void;
  sleepTimer: SleepTimerState;
  sleepRemainingMs: number | null;
  setSleepTimerMinutes: (minutes: number) => void;
  setSleepTimerEndOfVideo: (videoId: string) => void;
  clearSleepTimer: () => void;
  abRepeat: AbRepeatState;
  setAbRepeatEnabled: (enabled: boolean) => void;
  setAbRepeatA: (seconds: number | null) => void;
  setAbRepeatB: (seconds: number | null) => void;
  clearAbRepeat: () => void;
};

const GlobalMiniPlayerContext = createContext<GlobalMiniPlayerContextValue | null>(null);

export function useGlobalMiniPlayer(): GlobalMiniPlayerContextValue {
  const ctx = useContext(GlobalMiniPlayerContext);
  if (!ctx) throw new Error("useGlobalMiniPlayer must be used within GlobalMiniPlayerProvider");
  return ctx;
}

export function GlobalMiniPlayerProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const router = useRouter();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoEpoch, setVideoEpoch] = useState(0);

  const [active, setActiveState] = useState<ActivePlayerConfig | null>(null);
  const [miniEnabled, setMiniEnabledState] = useState(false);
  const [dockTarget, setDockTargetState] = useState<HTMLDivElement | null>(null);

  const [sleepTimer, setSleepTimerState] = useState<SleepTimerState>(() => {
    if (typeof window === "undefined") return { mode: "off" };
    try {
      const raw = localStorage.getItem(KEY_SLEEP_TIMER);
      if (!raw) return { mode: "off" };
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object") return { mode: "off" };
      const rec = parsed as Record<string, unknown>;
      const mode = String(rec.mode ?? "");

      if (mode === "minutes") {
        const endsAtMs = typeof rec.endsAtMs === "number" ? rec.endsAtMs : Number(rec.endsAtMs);
        const minutes = typeof rec.minutes === "number" ? rec.minutes : Number(rec.minutes);
        if (!Number.isFinite(endsAtMs) || !Number.isFinite(minutes) || minutes <= 0) {
          return { mode: "off" };
        }
        if (endsAtMs <= Date.now()) return { mode: "off" };
        return { mode: "minutes", endsAtMs, minutes };
      }

      if (mode === "end") {
        const videoId = String(rec.videoId ?? "").trim();
        if (!videoId) return { mode: "off" };
        return { mode: "end", videoId };
      }

      return { mode: "off" };
    } catch {
      return { mode: "off" };
    }
  });
  const sleepTimerRef = useRef<SleepTimerState>(sleepTimer);
  useEffect(() => {
    sleepTimerRef.current = sleepTimer;
  }, [sleepTimer]);

  const [sleepNow, setSleepNow] = useState(() => Date.now());

  useEffect(() => {
    if (sleepTimer.mode !== "minutes") return;
    const id = window.setInterval(() => setSleepNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [sleepTimer.mode]);

  const sleepRemainingMs = useMemo(() => {
    if (sleepTimer.mode !== "minutes") return null;
    return Math.max(0, sleepTimer.endsAtMs - sleepNow);
  }, [sleepNow, sleepTimer]);

  const persistSleepTimer = useCallback((next: SleepTimerState) => {
    if (typeof window === "undefined") return;
    try {
      if (next.mode === "off") localStorage.removeItem(KEY_SLEEP_TIMER);
      else localStorage.setItem(KEY_SLEEP_TIMER, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const setSleepTimer = useCallback(
    (next: SleepTimerState) => {
      setSleepTimerState(next);
      persistSleepTimer(next);
    },
    [persistSleepTimer],
  );

  const clearSleepTimer = useCallback(() => setSleepTimer({ mode: "off" }), [setSleepTimer]);

  const setSleepTimerMinutes = useCallback(
    (minutes: number) => {
      const safeMinutes = Math.max(1, Math.min(12 * 60, Math.floor(minutes)));
      const endsAtMs = Date.now() + safeMinutes * 60_000;
      setSleepTimer({ mode: "minutes", endsAtMs, minutes: safeMinutes });
    },
    [setSleepTimer],
  );

  const setSleepTimerEndOfVideo = useCallback(
    (videoId: string) => {
      const id = (videoId ?? "").trim();
      if (!id) return;
      setSleepTimer({ mode: "end", videoId: id });
    },
    [setSleepTimer],
  );

  const fireSleepTimer = useCallback(() => {
    try {
      videoRef.current?.pause();
    } catch {
      // ignore
    }
    clearSleepTimer();
  }, [clearSleepTimer]);

  useEffect(() => {
    if (sleepTimer.mode !== "minutes") return;
    const remaining = sleepTimer.endsAtMs - Date.now();
    if (remaining <= 0) {
      const t = window.setTimeout(() => fireSleepTimer(), 0);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => fireSleepTimer(), remaining);
    return () => window.clearTimeout(t);
  }, [fireSleepTimer, sleepTimer]);

  useEffect(() => {
    if (sleepTimer.mode !== "end") return;
    if (!active) return;
    if (active.videoId !== sleepTimer.videoId) {
      const t = window.setTimeout(() => clearSleepTimer(), 0);
      return () => window.clearTimeout(t);
    }
  }, [active, clearSleepTimer, sleepTimer]);

  const [abRepeat, setAbRepeatState] = useState<AbRepeatState>({
    enabled: false,
    aSeconds: null,
    bSeconds: null,
  });
  const abRepeatRef = useRef<AbRepeatState>(abRepeat);
  useEffect(() => {
    abRepeatRef.current = abRepeat;
  }, [abRepeat]);

  const activeVideoId = active?.videoId ?? null;

  useEffect(() => {
    if (!activeVideoId) return;
    if (typeof window === "undefined") return;
    const key = `${KEY_AB_REPEAT_PREFIX}${activeVideoId}`;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) {
        window.setTimeout(
          () => setAbRepeatState({ enabled: false, aSeconds: null, bSeconds: null }),
          0,
        );
        return;
      }
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object") {
        window.setTimeout(
          () => setAbRepeatState({ enabled: false, aSeconds: null, bSeconds: null }),
          0,
        );
        return;
      }
      const rec = parsed as Record<string, unknown>;
      const enabled = Boolean(rec.enabled);
      const aSeconds = typeof rec.aSeconds === "number" ? rec.aSeconds : Number(rec.aSeconds);
      const bSeconds = typeof rec.bSeconds === "number" ? rec.bSeconds : Number(rec.bSeconds);
      window.setTimeout(
        () =>
          setAbRepeatState({
            enabled,
            aSeconds: Number.isFinite(aSeconds) && aSeconds >= 0 ? aSeconds : null,
            bSeconds: Number.isFinite(bSeconds) && bSeconds >= 0 ? bSeconds : null,
          }),
        0,
      );
    } catch {
      window.setTimeout(
        () => setAbRepeatState({ enabled: false, aSeconds: null, bSeconds: null }),
        0,
      );
    }
  }, [activeVideoId]);

  useEffect(() => {
    if (!activeVideoId) return;
    if (typeof window === "undefined") return;
    const key = `${KEY_AB_REPEAT_PREFIX}${activeVideoId}`;
    try {
      if (!abRepeat.enabled && abRepeat.aSeconds == null && abRepeat.bSeconds == null) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(abRepeat));
      }
    } catch {
      // ignore
    }
  }, [abRepeat, activeVideoId]);

  const setAbRepeatEnabled = useCallback((enabled: boolean) => {
    setAbRepeatState((prev) => ({ ...prev, enabled }));
  }, []);

  const setAbRepeatA = useCallback((seconds: number | null) => {
    if (seconds == null) {
      setAbRepeatState((prev) => ({ ...prev, aSeconds: null }));
      return;
    }
    const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
    setAbRepeatState((prev) => ({ ...prev, aSeconds: safe }));
  }, []);

  const setAbRepeatB = useCallback((seconds: number | null) => {
    if (seconds == null) {
      setAbRepeatState((prev) => ({ ...prev, bSeconds: null }));
      return;
    }
    const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
    setAbRepeatState((prev) => ({ ...prev, bSeconds: safe }));
  }, []);

  const clearAbRepeat = useCallback(
    () =>
      setAbRepeatState({
        enabled: false,
        aSeconds: null,
        bSeconds: null,
      }),
    [],
  );

  const [portalHost] = useState<HTMLDivElement | null>(() => {
    if (typeof document === "undefined") return null;
    const el = document.createElement("div");
    el.dataset.vedioGlobalMiniPlayer = "1";
    el.className = "w-full";
    return el;
  });
  const miniMountRef = useRef<HTMLDivElement | null>(null);

  const isWatchRoute = useMemo(
    () => pathname === "/watch" || pathname.startsWith("/watch/"),
    [pathname],
  );

  const showMini = useMemo(() => {
    if (!active) return false;
    if (!miniEnabled) return false;
    if (dockTarget) return false;
    if (isWatchRoute) return false;
    return true;
  }, [active, dockTarget, isWatchRoute, miniEnabled]);

  useEffect(() => {
    if (!portalHost) return;
    return () => {
      portalHost.parentElement?.removeChild(portalHost);
    };
  }, [portalHost]);

  useEffect(() => {
    if (!portalHost) return;

    const parent = dockTarget ?? (showMini ? miniMountRef.current : null);

    if (!parent) {
      portalHost.parentElement?.removeChild(portalHost);
      return;
    }

    if (portalHost.parentElement !== parent) parent.appendChild(portalHost);
  }, [dockTarget, portalHost, showMini]);

  const setDockTarget = useCallback((node: HTMLDivElement | null) => {
    setDockTargetState(node);
  }, []);

  const setActive = useCallback((next: ActivePlayerConfig | null) => {
    setActiveState(next);
  }, []);

  const clearWatchHandlers = useCallback(() => {
    setActiveState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        onPlaybackRateChange: undefined,
        onLoadedMetadata: undefined,
        onPlay: undefined,
        onPause: undefined,
        onEnded: undefined,
        onRequestRetry: undefined,
      };
    });
  }, []);

  const setMiniEnabled = useCallback((enabled: boolean) => {
    setMiniEnabledState(enabled);
  }, []);

  const onVideoRefChange = useCallback((node: HTMLVideoElement | null) => {
    videoRef.current = node;
    setVideoEpoch((v) => v + 1);
  }, []);

  const closeMini = useCallback(() => {
    setMiniEnabledState(false);
    setActiveState((prev) => {
      if (!prev) return prev;
      try {
        videoRef.current?.pause();
      } catch {
        // ignore
      }
      return null;
    });
  }, []);

  const onBackToWatch = useCallback(() => {
    if (!active) return;
    router.push(active.watchPath);
  }, [active, router]);

  useEffect(() => {
    if (!active) return;
    if (isWatchRoute) return;
    if (!miniEnabled) return;
    const authHeader = active.authHeader;
    if (!authHeader) return;

    const lastSentRef = { at: 0, pos: 0 };

    const send = async () => {
      const el = videoRef.current;
      if (!el) return;
      if (!Number.isFinite(el.duration) || el.duration <= 0) return;
      if (!Number.isFinite(el.currentTime)) return;

      const now = Date.now();
      if (now - lastSentRef.at < 9_000) return;
      const pos = el.currentTime;
      if (Math.abs(pos - lastSentRef.pos) < 1) return;

      try {
        const res = await fetch(apiPath(`/v1/me/watch-progress/${encodeURIComponent(active.videoId)}`), {
          method: "PUT",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({
            positionSeconds: Math.max(0, Math.floor(pos)),
            durationSeconds: Math.max(1, Math.floor(el.duration)),
          }),
        });
        if (!res.ok) return;
        lastSentRef.at = now;
        lastSentRef.pos = Math.floor(pos);
      } catch {
        // ignore
      }
    };

    const interval = window.setInterval(() => void send(), 10_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") void send();
    };
    const onPageHide = () => void send();

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [active, isWatchRoute, miniEnabled]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (!active) return;
    if (!abRepeat.enabled) return;
    if (abRepeat.aSeconds == null || abRepeat.bSeconds == null) return;
    if (!Number.isFinite(abRepeat.aSeconds) || !Number.isFinite(abRepeat.bSeconds)) return;

    const a = Math.max(0, abRepeat.aSeconds);
    const b = Math.max(0, abRepeat.bSeconds);

    const onTimeUpdate = () => {
      if (el.paused) return;
      if (!Number.isFinite(el.currentTime)) return;
      const duration = Number.isFinite(el.duration) ? el.duration : null;
      const capB = duration && duration > 0 ? Math.min(b, Math.max(0, duration - 0.05)) : b;
      if (capB <= a + 0.01) return;
      if (el.currentTime + 0.001 < capB) return;
      el.currentTime = a;
      void el.play().catch(() => {
        // ignore
      });
    };

    el.addEventListener("timeupdate", onTimeUpdate);
    return () => el.removeEventListener("timeupdate", onTimeUpdate);
  }, [abRepeat, active, videoEpoch]);

  const ctx = useMemo<GlobalMiniPlayerContextValue>(
    () => ({
      videoRef,
      videoEpoch,
      active,
      miniEnabled,
      setMiniEnabled,
      setActive,
      setDockTarget,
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
    }),
    [
      active,
      abRepeat,
      clearAbRepeat,
      clearWatchHandlers,
      clearSleepTimer,
      miniEnabled,
      setActive,
      setAbRepeatA,
      setAbRepeatB,
      setAbRepeatEnabled,
      setDockTarget,
      setMiniEnabled,
      setSleepTimerEndOfVideo,
      setSleepTimerMinutes,
      sleepRemainingMs,
      sleepTimer,
      videoEpoch,
    ],
  );

  return (
    <GlobalMiniPlayerContext.Provider value={ctx}>
      {children}

      <div
        className={cx(
          "fixed bottom-4 right-4 z-40 w-[min(420px,calc(100vw-2rem))]",
          showMini ? "block" : "hidden",
        )}
      >
        {active ? (
          <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
            <button
              type="button"
              onClick={onBackToWatch}
              className={cx(
                "flex w-full items-center justify-between gap-2 border-b border-border px-3 py-2 text-left",
                "hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              )}
              title="Back to watch"
            >
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-foreground">
                  {active.title || "Now playing"}
                </div>
                <div className="truncate text-[11px] text-muted-foreground">
                  Click to return to Watch
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    closeMini();
                  }}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  title="Close mini player"
                >
                  Close
                </button>
              </div>
            </button>
            <div ref={miniMountRef} className="bg-black" />
          </div>
        ) : null}
      </div>

      {portalHost && active && (dockTarget || showMini)
        ? createPortal(
            <VideoPlayer
              src={active.src}
              title={active.title}
              poster={active.poster}
              playbackRate={active.playbackRate}
              onPlaybackRateChange={active.onPlaybackRateChange}
              videoRef={videoRef}
              onVideoRefChange={onVideoRefChange}
              tracks={active.tracks}
              storyboard={active.storyboard}
              chapters={active.chapters}
              captionStyle={active.captionStyle}
              captionsEnabled={active.captionsEnabled}
              onCaptionsEnabledChange={active.onCaptionsEnabledChange}
              captionLanguage={active.captionLanguage}
              onCaptionLanguageChange={active.onCaptionLanguageChange}
              onCaptionStyleFontScaleChange={active.onCaptionStyleFontScaleChange}
              onCaptionStyleTextOpacityChange={active.onCaptionStyleTextOpacityChange}
              onCaptionStyleBackgroundOpacityChange={active.onCaptionStyleBackgroundOpacityChange}
              onCaptionStyleReset={active.onCaptionStyleReset}
              onLoadedMetadata={active.onLoadedMetadata}
              onPlay={active.onPlay}
              onPause={active.onPause}
              onEnded={() => {
                const ab = abRepeatRef.current;
                const sleep = sleepTimerRef.current;
                const shouldBlockAutoplayNext =
                  sleep.mode === "end" && sleep.videoId === active.videoId;

                const shouldLoopFromAb =
                  ab.enabled && ab.aSeconds != null && ab.bSeconds != null && ab.bSeconds > ab.aSeconds;

                if (shouldLoopFromAb) {
                  const el = videoRef.current;
                  if (el && Number.isFinite(ab.aSeconds)) {
                    try {
                      el.currentTime = Math.max(0, ab.aSeconds ?? 0);
                      void el.play().catch(() => {
                        // ignore
                      });
                    } catch {
                      // ignore
                    }
                  }
                  return;
                }

                active.onEnded?.();

                if (shouldBlockAutoplayNext) {
                  clearSleepTimer();
                  return;
                }

                if (showMini && active.autoplayNextEnabled && active.nextVideoPath) {
                  setMiniEnabledState(false);
                  router.push(active.nextVideoPath);
                }
              }}
              onRequestRetry={active.onRequestRetry}
              variant={showMini ? "mini" : "full"}
            />,
            portalHost,
          )
        : null}
    </GlobalMiniPlayerContext.Provider>
  );
}
