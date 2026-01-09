"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";

type PatchVideoResponse = { videoId?: string; title?: string; description?: string; ok?: boolean; error?: string };
type ZodBadRequest = { error?: string; issues?: Array<{ message?: unknown }> };

export default function StudioDetailsEditor({
  videoId,
  initialTitle,
  initialDescription,
  authHeader,
  disabled,
  onUnauthorized,
  onSaved,
}: {
  videoId: string;
  initialTitle: string;
  initialDescription: string;
  authHeader: string;
  disabled?: boolean;
  onUnauthorized?: () => void;
  onSaved?: (next: { title: string; description: string }) => void;
}) {
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastVideoIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastVideoIdRef.current === videoId) return;
    lastVideoIdRef.current = videoId;
    setOpen(false);
    setTitle(initialTitle);
    setDescription(initialDescription);
    setError(null);
    setBusy(false);
  }, [initialDescription, initialTitle, videoId]);

  useEffect(() => {
    if (open) return;
    setTitle(initialTitle);
    setDescription(initialDescription);
  }, [initialDescription, initialTitle, open]);

  const save = useCallback(async () => {
    if (disabled || busy) return;

    const nextTitle = title.trim();
    const nextDescription = description;

    if (!nextTitle) {
      toast({ variant: "error", title: "Title is required." });
      return;
    }
    if (nextTitle.length > 200) {
      toast({ variant: "error", title: "Title is too long (max 200)." });
      return;
    }
    if (nextDescription.length > 5000) {
      toast({ variant: "error", title: "Description is too long (max 5000)." });
      return;
    }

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
        body: JSON.stringify({ title: nextTitle, description: nextDescription }),
      });

      if (res.status === 401 || res.status === 403) {
        onUnauthorized?.();
        throw new Error("Unauthorized");
      }

      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as (PatchVideoResponse | ZodBadRequest) | null;
        const msg = (() => {
          if (!data || typeof data !== "object") return "";
          const raw = data as ZodBadRequest;
          if (raw.error === "BAD_REQUEST" && Array.isArray(raw.issues) && raw.issues.length > 0) {
            const first = raw.issues[0];
            if (first && typeof first === "object" && "message" in first) {
              const m = (first as { message?: unknown }).message;
              if (typeof m === "string" && m.trim()) return m.trim();
            }
          }
          if ("error" in data && typeof (data as PatchVideoResponse).error === "string") {
            return String((data as PatchVideoResponse).error ?? "");
          }
          return "";
        })();

        throw new Error(msg ? `Save failed: ${msg}` : `Save failed: ${res.status}`);
      }

      const data = (await res.json().catch(() => null)) as PatchVideoResponse | null;
      const savedTitle =
        typeof data?.title === "string" && data.title.trim() ? data.title.trim() : nextTitle;
      const savedDescription =
        typeof data?.description === "string" ? data.description : nextDescription;

      onSaved?.({ title: savedTitle, description: savedDescription });
      toast({ variant: "success", title: "Details saved." });
      setOpen(false);
    } catch (e) {
      const msg = (e as Error).message || "Save failed";
      setError(msg);
      toast({ variant: "error", title: "Save failed.", description: msg, durationMs: 8_000 });
    } finally {
      setBusy(false);
    }
  }, [authHeader, busy, description, disabled, onSaved, onUnauthorized, title, toast, videoId]);

  return (
    <div className="space-y-2 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">Title & description</div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
          disabled={disabled || busy}
        >
          {open ? "Done" : "Edit details"}
        </button>
      </div>

      {open ? (
        <div className="space-y-3">
          <div className="space-y-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={ui.control.base}
              placeholder="Title (1–200 chars)…"
              disabled={disabled || busy}
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={[ui.control.base, "min-h-24 resize-y"].join(" ")}
              placeholder="Description (0–5000 chars)…"
              disabled={disabled || busy}
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => void save()}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
              disabled={disabled || busy}
            >
              {busy ? "Saving…" : "Save"}
            </button>
          </div>

          {error ? <div className="text-xs text-muted-foreground">{error}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
