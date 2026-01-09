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
  captionStyle?: { fontScale: number; backgroundOpacity: number };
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
    }),
    [
      active,
      clearWatchHandlers,
      miniEnabled,
      setActive,
      setDockTarget,
      setMiniEnabled,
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
              onLoadedMetadata={active.onLoadedMetadata}
              onPlay={active.onPlay}
              onPause={active.onPause}
              onEnded={() => {
                active.onEnded?.();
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
