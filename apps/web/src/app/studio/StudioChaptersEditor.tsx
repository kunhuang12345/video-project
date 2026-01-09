"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";

type ChaptersItem = { tSeconds: number; title: string };

function parseChaptersResponse(data: unknown): ChaptersItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as Record<string, unknown>;
  const items = Array.isArray(raw.items) ? raw.items : [];
  return items.flatMap((it) => {
    if (!it || typeof it !== "object") return [];
    const obj = it as Record<string, unknown>;
    const tSeconds =
      typeof obj.tSeconds === "number"
        ? obj.tSeconds
        : typeof obj.t_seconds === "number"
          ? obj.t_seconds
          : Number(obj.tSeconds ?? obj.t_seconds);
    const title = typeof obj.title === "string" ? obj.title.trim() : "";
    if (!Number.isFinite(tSeconds)) return [];
    if (!title) return [];
    return [{ tSeconds: Math.max(0, Math.floor(tSeconds)), title }];
  });
}

type ChapterDraft = {
  key: string;
  tSeconds: number;
  title: string;
};

function formatSeconds(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return String(safe);
}

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}:${Math.random().toString(16).slice(2)}`;
}

export default function StudioChaptersEditor({
  videoId,
  authHeader,
  disabled,
  onUnauthorized,
}: {
  videoId: string;
  authHeader: string;
  disabled?: boolean;
  onUnauthorized: () => void;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<ChapterDraft[]>([]);

  const lastVideoIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastVideoIdRef.current === videoId) return;
    lastVideoIdRef.current = videoId;
    setOpen(false);
    setLoading(false);
    setBusy(false);
    setError(null);
    setItems([]);
  }, [videoId]);

  const effectiveDisabled = Boolean(disabled || busy);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(apiPath(`/v1/me/videos/${encodeURIComponent(videoId)}/chapters`), {
        headers: { accept: "application/json", Authorization: authHeader },
      });

      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }

      if (res.status === 404) {
        setItems([]);
        setError("Chapters aren’t available yet.");
        return;
      }

      if (!res.ok) throw new Error(`Load failed: ${res.status}`);

      const parsed = parseChaptersResponse((await res.json()) as unknown);
      const next = parsed
        .slice(0, 100)
        .sort((a, b) => a.tSeconds - b.tSeconds)
        .map((it) => ({ key: newKey(), tSeconds: it.tSeconds, title: it.title }));
      setItems(next);
    } catch (e) {
      setError((e as Error).message || "Failed to load chapters");
    } finally {
      setLoading(false);
    }
  }, [authHeader, onUnauthorized, videoId]);

  useEffect(() => {
    if (!open) return;
    void refresh();
  }, [open, refresh]);

  const updateItem = useCallback((key: string, patch: Partial<ChapterDraft>) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  }, []);

  const removeItem = useCallback((key: string) => {
    setItems((prev) => prev.filter((it) => it.key !== key));
  }, []);

  const moveItem = useCallback((key: string, dir: -1 | 1) => {
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.key === key);
      if (idx < 0) return prev;
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const next = [...prev];
      const tmp = next[idx];
      next[idx] = next[nextIdx];
      next[nextIdx] = tmp;
      return next;
    });
  }, []);

  const addChapter = useCallback(() => {
    setItems((prev) => {
      const sorted = [...prev].sort((a, b) => a.tSeconds - b.tSeconds);
      const last = sorted.at(-1);
      const nextSeconds = Math.max(0, (last?.tSeconds ?? -10) + 10);
      return [
        ...prev,
        { key: newKey(), tSeconds: nextSeconds, title: "Chapter" },
      ];
    });
    setError(null);
  }, []);

  const normalizedItems = useMemo(() => {
    return items.map((it) => ({
      ...it,
      title: it.title.trim(),
      tSeconds: Math.max(0, Math.floor(it.tSeconds)),
    }));
  }, [items]);

  const save = useCallback(async () => {
    if (effectiveDisabled) return;

    const cleaned = normalizedItems
      .map((it) => ({ tSeconds: it.tSeconds, title: it.title }))
      .filter((it) => it.title);

    if (cleaned.length > 100) {
      toast({ variant: "error", title: "Max 100 chapters." });
      return;
    }

    for (const it of cleaned) {
      if (!Number.isFinite(it.tSeconds) || it.tSeconds < 0) {
        toast({ variant: "error", title: "Invalid time (seconds)." });
        return;
      }
      if (it.title.length < 1 || it.title.length > 80) {
        toast({ variant: "error", title: "Titles must be 1–80 characters." });
        return;
      }
    }

    const sorted = [...cleaned].sort((a, b) => a.tSeconds - b.tSeconds);
    const seen = new Set<number>();
    for (const it of sorted) {
      if (seen.has(it.tSeconds)) {
        toast({ variant: "error", title: "Chapter times must be unique." });
        return;
      }
      seen.add(it.tSeconds);
    }

    setBusy(true);
    setError(null);

    try {
      const res = await fetch(apiPath(`/v1/me/videos/${encodeURIComponent(videoId)}/chapters`), {
        method: "PUT",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ items: sorted }),
      });

      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }

      if (res.status === 404) {
        toast({
          variant: "info",
          title: "Chapters not available yet.",
          description: "This server doesn’t support structured chapters yet.",
        });
        return;
      }

      if (!res.ok) throw new Error(`Save failed: ${res.status}`);

      toast({ variant: "success", title: "Chapters saved." });
      const next = sorted.map((it) => ({ key: newKey(), tSeconds: it.tSeconds, title: it.title }));
      setItems(next);
    } catch (e) {
      const message = (e as Error).message || "Save failed";
      setError(message);
      toast({ variant: "error", title: "Save failed.", description: message, durationMs: 7_000 });
    } finally {
      setBusy(false);
    }
  }, [authHeader, effectiveDisabled, normalizedItems, onUnauthorized, toast, videoId]);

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
        Chapters
      </summary>

      <div className="mt-3 space-y-3">
        {loading ? (
          <div className={cx("h-9", ui.skeleton)} />
        ) : error ? (
          <div className="text-xs text-muted-foreground">{error}</div>
        ) : normalizedItems.length === 0 ? (
          <div className="text-xs text-muted-foreground">No chapters yet.</div>
        ) : null}

        <div className="space-y-2">
          {normalizedItems.map((it, idx) => (
            <div key={it.key} className="rounded-xl border border-border bg-surface px-3 py-3">
              <div className="grid gap-2 sm:grid-cols-[6.5rem,1fr] sm:items-end">
                <label className="grid gap-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Seconds</span>
                  <input
                    inputMode="numeric"
                    value={formatSeconds(it.tSeconds)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const n = raw.trim() ? Number(raw) : 0;
                      updateItem(it.key, { tSeconds: Number.isFinite(n) ? Math.max(0, n) : 0 });
                    }}
                    className={cx(ui.control.base, "h-9 text-sm")}
                    disabled={effectiveDisabled}
                  />
                </label>
                <label className="grid gap-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Title</span>
                  <input
                    value={it.title}
                    onChange={(e) => updateItem(it.key, { title: e.target.value })}
                    className={cx(ui.control.base, "h-9 text-sm")}
                    disabled={effectiveDisabled}
                    placeholder="Chapter title…"
                  />
                </label>
              </div>

              <div className="mt-2 flex flex-wrap justify-between gap-2">
                <div className="text-xs text-muted-foreground">#{idx + 1}</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => moveItem(it.key, -1)}
                    disabled={effectiveDisabled || idx === 0}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(it.key, 1)}
                    disabled={effectiveDisabled || idx === normalizedItems.length - 1}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Down
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(it.key)}
                    disabled={effectiveDisabled}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap justify-between gap-2">
          <button
            type="button"
            onClick={addChapter}
            disabled={effectiveDisabled || normalizedItems.length >= 100}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Add chapter
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={effectiveDisabled}
            className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
          >
            {busy ? "Saving…" : "Save"}
          </button>
        </div>

        <div className="text-xs text-muted-foreground">
          Saved order is based on time (seconds) and must be strictly increasing.
        </div>
      </div>
    </details>
  );
}

