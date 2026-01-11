"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { apiPath } from "@/lib/apiBasePath";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";

type CaptionItem = {
  lang: string;
  label?: string | null;
  url: string;
  expiresAt?: string | null;
};

type CaptionsListResponse = { items?: unknown[] };

type UploadUrlResponse = {
  uploadId: string;
  url: string;
  expiresAt?: string;
  bucket?: string;
  objectKey?: string;
  method?: string;
};

function parseCaptionItems(data: unknown): CaptionItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as CaptionsListResponse;
  const items = Array.isArray(raw.items) ? raw.items : [];
  return items.flatMap((it) => {
    if (!it || typeof it !== "object") return [];
    const obj = it as Record<string, unknown>;
    const lang = typeof obj.lang === "string" ? obj.lang.trim() : "";
    const url = typeof obj.url === "string" ? obj.url.trim() : "";
    if (!lang || !url) return [];
    const label = typeof obj.label === "string" ? obj.label.trim() : null;
    const expiresAt = typeof obj.expiresAt === "string" ? obj.expiresAt : null;
    return [{ lang, label, url, expiresAt }];
  });
}

function normalizeLang(value: string): string {
  return value.trim().toLowerCase();
}

export default function StudioCaptionsManager({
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

  const [lang, setLang] = useState("en");
  const [label, setLabel] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const [items, setItems] = useState<CaptionItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveDisabled = Boolean(disabled || busy);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/captions`), {
        headers: { accept: "application/json" },
      });
      if (res.status === 404) {
        setItems([]);
        setError("Captions are not available yet.");
        return;
      }
      if (!res.ok) throw new Error(`List failed: ${res.status}`);
      setItems(parseCaptionItems((await res.json()) as unknown));
    } catch (e) {
      setError((e as Error).message || "Failed to load captions");
    } finally {
      setLoading(false);
    }
  }, [videoId]);

  useEffect(() => {
    if (!open) return;
    void refresh();
  }, [open, refresh]);

  const existingLangs = useMemo(
    () => new Set((items ?? []).map((it) => normalizeLang(it.lang))),
    [items],
  );

  const upload = useCallback(async () => {
    if (effectiveDisabled) return;
    const normalizedLang = normalizeLang(lang);
    if (!normalizedLang) {
      toast({ variant: "error", title: "Language is required." });
      return;
    }
    if (!file) {
      toast({ variant: "error", title: "Choose a .vtt file." });
      return;
    }
    if (!file.name.toLowerCase().endsWith(".vtt")) {
      toast({ variant: "error", title: "Only .vtt files are supported." });
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const createRes = await fetch(
        apiPath(`/v1/me/videos/${encodeURIComponent(videoId)}/captions/upload-url`),
        {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({
            lang: normalizedLang,
            label: label.trim() ? label.trim() : undefined,
            contentType: "text/vtt",
          }),
        },
      );

      if (createRes.status === 401 || createRes.status === 403) {
        onUnauthorized();
        return;
      }

      if (createRes.status === 404) {
        toast({
          variant: "info",
          title: "Captions not available yet.",
          description: "This server doesn’t support caption uploads yet.",
        });
        return;
      }

      if (!createRes.ok) throw new Error(`Upload init failed: ${createRes.status}`);
      const upload = (await createRes.json()) as UploadUrlResponse;
      if (!upload || typeof upload.uploadId !== "string" || typeof upload.url !== "string") {
        throw new Error("Upload init response invalid.");
      }

      const putRes = await fetch(upload.url, {
        method: "PUT",
        headers: { "content-type": "text/vtt" },
        body: file,
      });
      if (!putRes.ok) throw new Error(`Upload failed: ${putRes.status}`);

      const completeRes = await fetch(
        apiPath(`/v1/me/videos/${encodeURIComponent(videoId)}/captions/upload-complete`),
        {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ uploadId: upload.uploadId }),
        },
      );

      if (completeRes.status === 401 || completeRes.status === 403) {
        onUnauthorized();
        return;
      }
      if (completeRes.status === 404) {
        toast({
          variant: "info",
          title: "Captions not available yet.",
          description: "This server doesn’t support caption uploads yet.",
        });
        return;
      }
      if (!completeRes.ok) throw new Error(`Complete failed: ${completeRes.status}`);

      toast({
        variant: "success",
        title: existingLangs.has(normalizedLang) ? "Captions replaced." : "Captions uploaded.",
      });
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await refresh();
    } catch (e) {
      toast({
        variant: "error",
        title: "Upload failed.",
        description: (e as Error).message || "Failed to upload captions",
        durationMs: 6_000,
      });
    } finally {
      setBusy(false);
    }
  }, [authHeader, effectiveDisabled, existingLangs, file, label, lang, onUnauthorized, refresh, toast, videoId]);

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
        Captions (WebVTT)
      </summary>

      <div className="mt-3 space-y-3">
        {loading ? (
          <div className={cx("h-9", ui.skeleton)} />
        ) : error ? (
          <div className="text-xs text-muted-foreground">{error}</div>
        ) : items && items.length === 0 ? (
          <div className="text-xs text-muted-foreground">No captions uploaded yet.</div>
        ) : items ? (
          <div className="space-y-1 text-xs text-muted-foreground">
            {items.map((it) => (
              <div key={it.lang} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-mono text-foreground">{it.lang}</span>
                  {it.label ? <span className="ml-2">({it.label})</span> : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    disabled={effectiveDisabled}
                    onClick={() => {
                      setLang(it.lang);
                      setLabel(it.label ?? "");
                      queueMicrotask(() => fileInputRef.current?.click());
                    }}
                  >
                    Replace
                  </button>
                  <a
                    href={it.url}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 underline underline-offset-4 hover:text-foreground"
                  >
                    Open
                  </a>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1">
            <span className="text-xs font-medium text-muted-foreground">Lang</span>
            <input
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              className={ui.control.base}
              disabled={effectiveDisabled}
              placeholder="en"
            />
          </label>
          <label className="grid gap-1 sm:col-span-2">
            <span className="text-xs font-medium text-muted-foreground">Label (optional)</span>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className={ui.control.base}
              disabled={effectiveDisabled}
              placeholder="English"
            />
          </label>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <input
            ref={fileInputRef}
            type="file"
            accept=".vtt,text/vtt"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            disabled={effectiveDisabled}
            className="text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface file:px-3 file:py-2 file:text-sm file:font-medium file:text-foreground"
          />
          <button
            type="button"
            onClick={() => void upload()}
            disabled={effectiveDisabled || !file}
            className={cx(ui.button.base, ui.button.primary, ui.button.sm, "shrink-0")}
          >
            {busy ? "Uploading…" : existingLangs.has(normalizeLang(lang)) ? "Replace" : "Upload"}
          </button>
        </div>
      </div>
    </details>
  );
}
