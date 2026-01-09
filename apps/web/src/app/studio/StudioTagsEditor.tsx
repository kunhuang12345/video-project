"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { normalizeTag } from "@/lib/p5Discoverability";

function normalizeTagList(raw: string[] | null | undefined): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const it of raw) {
    if (typeof it !== "string") continue;
    const normalized = normalizeTag(it);
    if (!normalized) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
    if (out.length >= 10) break;
  }
  return out;
}

type PatchTagsResponse = { tags?: string[]; videoId?: string; ok?: boolean };

export default function StudioTagsEditor({
  videoId,
  initialTags,
  authHeader,
  disabled,
  onUnauthorized,
  onSaved,
}: {
  videoId: string;
  initialTags?: string[] | null;
  authHeader: string;
  disabled?: boolean;
  onUnauthorized?: () => void;
  onSaved?: (tags: string[]) => void;
}) {
  const { toast } = useToast();

  const normalizedInitial = useMemo(() => normalizeTagList(initialTags), [initialTags]);
  const [open, setOpen] = useState(false);
  const [tags, setTags] = useState<string[]>(normalizedInitial);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastVideoIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastVideoIdRef.current === videoId) return;
    lastVideoIdRef.current = videoId;
    setOpen(false);
    setTags(normalizedInitial);
    setDraft("");
    setError(null);
    setBusy(false);
  }, [normalizedInitial, videoId]);

  useEffect(() => {
    if (open) return;
    setTags(normalizedInitial);
  }, [normalizedInitial, open]);

  const addTags = useCallback(() => {
    const parts = draft
      .split(",")
      .map((it) => it.trim())
      .filter(Boolean);
    if (parts.length === 0) return;

    const next = [...tags];
    const seen = new Set(next);
    const added: string[] = [];

    for (const part of parts) {
      const normalized = normalizeTag(part);
      if (!normalized) {
        toast({
          variant: "error",
          title: "Invalid tag.",
          description: "Tags must be 1–24 characters (trimmed).",
        });
        continue;
      }
      if (seen.has(normalized)) continue;
      if (next.length >= 10) {
        toast({ variant: "error", title: "Max 10 tags." });
        break;
      }
      seen.add(normalized);
      next.push(normalized);
      added.push(normalized);
    }

    if (added.length > 0) {
      setTags(next);
      setDraft("");
      setError(null);
    }
  }, [draft, tags, toast]);

  const removeTag = useCallback((tag: string) => {
    setTags((prev) => prev.filter((t) => t !== tag));
  }, []);

  const save = useCallback(async () => {
    if (disabled || busy) return;
    setBusy(true);
    setError(null);

    try {
      const res = await fetch(apiPath(`/v1/me/videos/${encodeURIComponent(videoId)}`), {
        method: "PATCH",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ tags }),
      });

      if (res.status === 401 || res.status === 403) {
        onUnauthorized?.();
        throw new Error("Unauthorized");
      }

      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as unknown;
        const msg =
          data && typeof data === "object" && "error" in data
            ? String((data as { error?: unknown }).error ?? "")
            : "";
        throw new Error(msg ? `Save failed: ${msg}` : `Save failed: ${res.status}`);
      }

      const data = (await res.json().catch(() => null)) as PatchTagsResponse | null;
      const nextTags = normalizeTagList(data?.tags ?? tags);
      setTags(nextTags);
      onSaved?.(nextTags);

      toast({ variant: "success", title: "Tags saved." });
      setOpen(false);
    } catch (e) {
      const msg = (e as Error).message || "Save failed";
      setError(msg);
      toast({ variant: "error", title: "Save failed.", description: msg });
    } finally {
      setBusy(false);
    }
  }, [authHeader, busy, disabled, onSaved, onUnauthorized, tags, toast, videoId]);

  const hasTags = tags.length > 0;

  return (
    <div className="space-y-2 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {hasTags ? (
            tags.map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-1 text-[11px] font-medium text-muted-foreground"
              >
                #{t}
                {open ? (
                  <button
                    type="button"
                    className="rounded px-1 text-muted-foreground transition hover:bg-surface-2 hover:text-foreground"
                    onClick={() => removeTag(t)}
                    disabled={busy || disabled}
                    aria-label={`Remove ${t}`}
                  >
                    ×
                  </button>
                ) : null}
              </span>
            ))
          ) : (
            <span className="text-xs text-muted-foreground">No tags</span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
          disabled={disabled || busy}
        >
          {open ? "Done" : "Edit tags"}
        </button>
      </div>

      {open ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Add tag (comma-separated)…"
              className={[
                "w-full max-w-sm rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              ].join(" ")}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addTags();
                }
              }}
              disabled={disabled || busy}
            />
            <button
              type="button"
              onClick={addTags}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              disabled={disabled || busy}
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => void save()}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
              disabled={disabled || busy}
            >
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
          <div className="text-xs text-muted-foreground">
            Max 10 tags · 1–24 chars · normalized lowercase
          </div>
          {error ? <div className="text-xs text-muted-foreground">{error}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
