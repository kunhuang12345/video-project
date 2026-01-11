"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";

const AUTOPLAY_NEXT_KEY = "vedio.watch.autoplayNextEnabled.v1";
const PLAYBACK_RATE_KEY = "vedio.playbackRate";
const CAPTIONS_ENABLED_KEY = "vedio.watch.cc.enabled.v1";
const CAPTION_LANG_KEY = "vedio.watch.cc.lang.v1";
const CAPTION_FONT_SCALE_KEY = "vedio.watch.cc.style.fontScale.v1";
const CAPTION_TEXT_OPACITY_KEY = "vedio.watch.cc.style.textOpacity.v1";
const CAPTION_BG_OPACITY_KEY = "vedio.watch.cc.style.bgOpacity.v1";

const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function readBool(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw === "1") return true;
    if (raw === "0") return false;
  } catch {
    // ignore
  }
  return fallback;
}

function readNumber(key: string, fallback: number): number {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    const n = raw == null ? NaN : Number(raw);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
}

export default function PlaybackDefaultsClient() {
  const { toast } = useToast();

  const [autoplayNextEnabled, setAutoplayNextEnabled] = useState<boolean>(() =>
    readBool(AUTOPLAY_NEXT_KEY, true),
  );
  const [playbackRate, setPlaybackRate] = useState<number>(() => {
    const n = readNumber(PLAYBACK_RATE_KEY, 1);
    return PLAYBACK_RATES.includes(n as (typeof PLAYBACK_RATES)[number]) ? n : 1;
  });
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(() =>
    readBool(CAPTIONS_ENABLED_KEY, false),
  );
  const [captionFontScale, setCaptionFontScale] = useState<number>(() => {
    const n = readNumber(CAPTION_FONT_SCALE_KEY, 1);
    return Number.isFinite(n) && n > 0 ? n : 1;
  });
  const [captionTextOpacity, setCaptionTextOpacity] = useState<number>(() =>
    clamp01(readNumber(CAPTION_TEXT_OPACITY_KEY, 1)),
  );
  const [captionBgOpacity, setCaptionBgOpacity] = useState<number>(() =>
    clamp01(readNumber(CAPTION_BG_OPACITY_KEY, 0.6)),
  );

  useEffect(() => {
    try {
      localStorage.setItem(AUTOPLAY_NEXT_KEY, autoplayNextEnabled ? "1" : "0");
    } catch {
      // ignore
    }
  }, [autoplayNextEnabled]);

  useEffect(() => {
    if (!PLAYBACK_RATES.includes(playbackRate as (typeof PLAYBACK_RATES)[number])) return;
    try {
      localStorage.setItem(PLAYBACK_RATE_KEY, String(playbackRate));
    } catch {
      // ignore
    }
  }, [playbackRate]);

  useEffect(() => {
    try {
      localStorage.setItem(CAPTIONS_ENABLED_KEY, captionsEnabled ? "1" : "0");
    } catch {
      // ignore
    }
  }, [captionsEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(CAPTION_FONT_SCALE_KEY, String(captionFontScale));
      localStorage.setItem(CAPTION_TEXT_OPACITY_KEY, String(captionTextOpacity));
      localStorage.setItem(CAPTION_BG_OPACITY_KEY, String(captionBgOpacity));
    } catch {
      // ignore
    }
  }, [captionBgOpacity, captionFontScale, captionTextOpacity]);

  const rateOptions = useMemo(
    () => PLAYBACK_RATES.map((v) => ({ value: v, label: `${v}×` })),
    [],
  );

  const onReset = () => {
    if (!confirm("Reset playback defaults?")) return;
    setAutoplayNextEnabled(true);
    setPlaybackRate(1);
    setCaptionsEnabled(false);
    setCaptionFontScale(1);
    setCaptionTextOpacity(1);
    setCaptionBgOpacity(0.6);
    try {
      localStorage.removeItem(CAPTION_LANG_KEY);
    } catch {
      // ignore
    }
    toast({ variant: "info", title: "Playback defaults reset." });
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Playback defaults</h1>
          <p className="text-sm text-muted-foreground">
            Applies to new playback sessions on this device.
          </p>
        </div>
        <Link
          href="/settings"
          className={[ui.button.base, ui.button.secondary, ui.button.sm].join(" ")}
        >
          Back
        </Link>
      </div>

      <div className="space-y-5 rounded-2xl border border-border bg-surface p-4">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className={ui.control.checkbox}
            checked={autoplayNextEnabled}
            onChange={(e) => setAutoplayNextEnabled(e.target.checked)}
          />
          <span className="space-y-1">
            <span className="block text-sm font-medium text-foreground">Autoplay next</span>
            <span className="block text-sm text-muted-foreground">
              Automatically play the next video when one ends.
            </span>
          </span>
        </label>

        <div className="space-y-2">
          <label className="block text-sm font-medium text-foreground" htmlFor="rate">
            Default speed
          </label>
          <select
            id="rate"
            className={ui.control.base}
            value={String(playbackRate)}
            onChange={(e) => setPlaybackRate(Number(e.target.value))}
          >
            {rateOptions.map((opt) => (
              <option key={opt.value} value={String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className={ui.control.checkbox}
            checked={captionsEnabled}
            onChange={(e) => setCaptionsEnabled(e.target.checked)}
          />
          <span className="space-y-1">
            <span className="block text-sm font-medium text-foreground">
              Captions enabled by default
            </span>
            <span className="block text-sm text-muted-foreground">
              When captions are available, turn them on automatically.
            </span>
          </span>
        </label>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <label className="block text-sm font-medium text-foreground" htmlFor="ccFont">
              Caption size
            </label>
            <input
              id="ccFont"
              className={ui.control.base}
              type="number"
              min={0.5}
              max={2}
              step={0.1}
              value={String(captionFontScale)}
              onChange={(e) => setCaptionFontScale(Math.max(0.5, Number(e.target.value) || 1))}
            />
          </div>
          <div className="space-y-2">
            <label className="block text-sm font-medium text-foreground" htmlFor="ccText">
              Text opacity
            </label>
            <input
              id="ccText"
              className={ui.control.base}
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={String(captionTextOpacity)}
              onChange={(e) => setCaptionTextOpacity(clamp01(Number(e.target.value) || 0))}
            />
          </div>
          <div className="space-y-2">
            <label className="block text-sm font-medium text-foreground" htmlFor="ccBg">
              Background opacity
            </label>
            <input
              id="ccBg"
              className={ui.control.base}
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={String(captionBgOpacity)}
              onChange={(e) => setCaptionBgOpacity(clamp01(Number(e.target.value) || 0))}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="text-sm text-muted-foreground">
            Current video pages may require a refresh to pick up changes.
          </div>
          <button
            type="button"
            className={[ui.button.base, ui.button.secondary, ui.button.sm].join(" ")}
            onClick={onReset}
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}

