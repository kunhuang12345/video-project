"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { apiPath } from "@/lib/apiBasePath";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";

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
  return {
    intervalSeconds: Math.floor(intervalSeconds),
    width: Math.floor(width),
    height: Math.floor(height),
    items,
  };
}

export default function StudioStoryboardThumbnailPicker({
  videoId,
  authHeader,
  disabled,
  onUnauthorized,
  onThumbnailUrl,
}: {
  videoId: string;
  authHeader: string;
  disabled?: boolean;
  onUnauthorized: () => void;
  onThumbnailUrl: (url: string | null) => void;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);

  const [storyboard, setStoryboard] = useState<Storyboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedT, setSelectedT] = useState<number | null>(null);

  const effectiveDisabled = Boolean(disabled || busy);

  useEffect(() => {
    if (!open) return;
    setStoryboard(null);
    setSelectedT(null);

    const ac = new AbortController();
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/storyboard`), {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });

        if (res.status === 404) {
          setStoryboard(null);
          setError("Storyboard isn’t available for this video yet.");
          return;
        }
        if (!res.ok) throw new Error(`Load failed: ${res.status}`);

        const parsed = extractStoryboard((await res.json()) as unknown);
        if (!parsed) {
          setStoryboard(null);
          setError("Storyboard isn’t available for this video yet.");
          return;
        }
        setStoryboard(parsed);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load storyboard");
        }
      } finally {
        setLoading(false);
      }
    })();

    return () => ac.abort();
  }, [open, videoId]);

  const selectedUrl = useMemo(() => {
    if (selectedT == null) return null;
    return storyboard?.items.find((it) => it.t === selectedT)?.url ?? null;
  }, [selectedT, storyboard?.items]);

  const onApply = useCallback(async () => {
    if (effectiveDisabled) return;
    if (selectedT == null) {
      toast({ variant: "error", title: "Select a frame." });
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(
        apiPath(`/v1/me/videos/${encodeURIComponent(videoId)}/thumbnail/from-storyboard`),
        {
          method: "POST",
          headers: {
            accept: "application/json",
            Authorization: authHeader,
            "content-type": "application/json",
          },
          body: JSON.stringify({ tSeconds: selectedT }),
        },
      );

      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }

      if (res.status === 404) {
        toast({
          variant: "info",
          title: "Storyboard thumbnail not available.",
          description: "Try a different frame, or wait until storyboard is ready.",
        });
        return;
      }

      if (!res.ok) throw new Error(`Set thumbnail failed: ${res.status}`);

      const data = (await res.json()) as unknown;
      const url =
        data && typeof data === "object" && "thumbnailUrl" in data
          ? ((data as { thumbnailUrl?: unknown }).thumbnailUrl as unknown)
          : null;
      onThumbnailUrl(typeof url === "string" ? url : null);
      toast({ variant: "success", title: "Thumbnail updated." });
    } catch (e) {
      toast({
        variant: "error",
        title: "Thumbnail update failed.",
        description: (e as Error).message || "Failed to set thumbnail",
      });
    } finally {
      setBusy(false);
    }
  }, [authHeader, effectiveDisabled, onThumbnailUrl, onUnauthorized, selectedT, toast, videoId]);

  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    if (selectedT == null) return;
    const target = el.querySelector<HTMLButtonElement>(`button[data-t="${selectedT}"]`);
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedT]);

  return (
    <details
      className="rounded-xl border border-border bg-surface-2/30 p-3"
      onToggle={(e) => setOpen(Boolean((e.target as HTMLDetailsElement).open))}
    >
      <summary
        className={cx(
          "cursor-pointer list-none font-medium [&::-webkit-details-marker]:hidden",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        Thumbnail (Storyboard)
      </summary>

      <div className="mt-3 space-y-3">
        {loading ? (
          <div className={cx("h-9", ui.skeleton)} />
        ) : error ? (
          <div className="text-xs text-muted-foreground">{error}</div>
        ) : storyboard ? (
          <>
            <div className="text-xs text-muted-foreground">
              Pick a frame and set it as the thumbnail.
            </div>

            <div
              ref={gridRef}
              className="grid max-h-[22rem] grid-cols-3 gap-2 overflow-auto rounded-xl border border-border bg-surface p-2 sm:grid-cols-4"
            >
              {storyboard.items.slice(0, 120).map((it) => {
                const active = it.t === selectedT;
                return (
                  <button
                    key={it.t}
                    type="button"
                    data-t={it.t}
                    onClick={() => setSelectedT(it.t)}
                    className={cx(
                      "overflow-hidden rounded-lg border transition",
                      active
                        ? "border-accent ring-2 ring-ring"
                        : "border-border hover:border-muted-foreground/40",
                    )}
                    disabled={effectiveDisabled}
                    title={`${it.t}s`}
                  >
                    <img
                      src={it.url}
                      alt=""
                      loading="lazy"
                      className="h-16 w-full object-cover"
                    />
                    <div className="px-1 py-1 text-[10px] text-muted-foreground">{it.t}s</div>
                  </button>
                );
              })}
            </div>

            {selectedUrl ? (
              <div className="rounded-xl border border-border bg-surface p-3">
                <div className="text-xs font-medium text-muted-foreground">Preview</div>
                <div className="mt-2 overflow-hidden rounded-xl border border-border">
                  <img src={selectedUrl} alt="" className="w-full object-cover" />
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-muted-foreground">
                {selectedT == null ? "No frame selected." : `Selected: ${selectedT}s`}
              </div>
              <button
                type="button"
                className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
                onClick={() => void onApply()}
                disabled={effectiveDisabled || selectedT == null}
              >
                {busy ? "Saving…" : "Set thumbnail"}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </details>
  );
}

