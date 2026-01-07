"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

type CreateVideoResponse = { videoId: string };

type UploadUrlResponse = {
  uploadId: string;
  url: string;
  expiresAt: string;
  headers?: Record<string, string>;
};

type AuthMeResponse = {
  user?: {
    isAdmin?: boolean;
    is_admin?: boolean;
  };
};

async function putWithProgress(params: {
  url: string;
  file: File;
  contentType: string;
  onProgress: (pct: number) => void;
}): Promise<void> {
  const { url, file, contentType, onProgress } = params;
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Content-Type", contentType);

    xhr.upload.onprogress = (evt) => {
      if (!evt.lengthComputable) return;
      const pct = Math.round((evt.loaded / evt.total) * 100);
      onProgress(pct);
    };
    xhr.onerror = () => reject(new Error("Upload failed (network error)"));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      reject(new Error(`Upload failed: ${xhr.status}`));
    };
    xhr.send(file);
  });
}

export default function UploadPage() {
  const router = useRouter();
  const { toast } = useToast();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [token, setToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const stored = getStoredAuthToken();
    if (!stored) {
      setAuthChecked(true);
      return;
    }
    setToken(stored);
    setAuthChecked(true);
  }, []);

  const authHeader = useMemo(
    () => (token ? bearerToken(token) : null),
    [token],
  );

  useEffect(() => {
    if (!authHeader) return;
    const ac = new AbortController();

    (async () => {
      try {
        const res = await fetch("/api/v1/auth/me", {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });
        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          setIsAdmin(false);
          return;
        }
        if (!res.ok) {
          setIsAdmin(false);
          return;
        }
        const auth = (await res.json()) as AuthMeResponse;
        const raw = auth?.user?.isAdmin ?? auth?.user?.is_admin;
        setIsAdmin(Boolean(raw));
      } catch (e) {
        if ((e as Error).name !== "AbortError") setIsAdmin(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader]);

  const canSubmit = useMemo(() => {
    if (busy) return false;
    if (!file) return false;
    return true;
  }, [busy, file]);

  const validateFile = useCallback((f: File | null): string | null => {
    if (!f) return "Choose an MP4 file.";
    const looksLikeMp4 =
      (f.type && f.type.toLowerCase() === "video/mp4") ||
      f.name.toLowerCase().endsWith(".mp4");
    if (!looksLikeMp4) return "Only MP4 is supported in Phase 0.";
    if (f.size <= 0) return "File is empty.";
    return null;
  }, []);

  const onSubmit = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref("/upload"));
      return;
    }

    const fileError = validateFile(file);
    if (fileError) {
      setError(fileError);
      toast({ variant: "error", title: fileError });
      return;
    }

    const safeTitle = title.trim() || (file?.name ? file.name : "Untitled");

    setBusy(true);
    setProgress(0);
    setError(null);

    try {
      // 1) create draft video
      const createRes = await fetch("/api/v1/videos", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ title: safeTitle, description }),
      });
      if (createRes.status === 401 || createRes.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref("/upload"));
        router.refresh();
        return;
      }
      if (!createRes.ok) throw new Error(`Create failed: ${createRes.status}`);
      const created = (await createRes.json()) as CreateVideoResponse;
      const videoId = created.videoId;
      if (!videoId) throw new Error("Create failed: missing videoId");

      // 2) request upload URL
      const upRes = await fetch(`/api/v1/videos/${encodeURIComponent(videoId)}/upload-url`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          Authorization: authHeader,
        },
        body: "{}",
      });
      if (upRes.status === 401 || upRes.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref("/upload"));
        router.refresh();
        return;
      }
      if (!upRes.ok) throw new Error(`Upload URL failed: ${upRes.status}`);
      const upload = (await upRes.json()) as UploadUrlResponse;
      if (!upload.url || !upload.uploadId) throw new Error("Upload URL invalid");

      // 3) PUT to MinIO (direct, CORS)
      setProgress(1);
      const contentType = "video/mp4";
      await putWithProgress({
        url: upload.url,
        file: file as File,
        contentType,
        onProgress: (pct) => setProgress(pct),
      });

      // 4) finalize
      const completeRes = await fetch(
        `/api/v1/videos/${encodeURIComponent(videoId)}/upload-complete`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ uploadId: upload.uploadId }),
        },
      );
      if (completeRes.status === 401 || completeRes.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref("/upload"));
        router.refresh();
        return;
      }
      if (!completeRes.ok) throw new Error(`Finalize failed: ${completeRes.status}`);

      // 5) go watch
      toast({
        variant: "success",
        title: "Upload complete.",
        description: "Your video is unlisted by default until an admin publishes it.",
      });
      router.push(`/watch/${encodeURIComponent(videoId)}`);
      router.refresh();
    } catch (e) {
      const message = (e as Error).message || "Upload failed";
      setError(message);
      toast({ variant: "error", title: "Upload failed.", description: message });
      setBusy(false);
      return;
    }
  }, [authHeader, description, file, router, title, toast, validateFile]);

  if (!authChecked) {
    return (
      <div className="mx-auto max-w-2xl">
        <div className={cx("h-44", ui.skeleton)} />
      </div>
    );
  }

  if (!authHeader) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Upload</h1>
          <p className="mt-1 text-sm text-muted-foreground">Upload requires login.</p>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Please log in</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Click <span className="text-foreground">Log in</span>, then return to upload your MP4.
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              href={loginHref("/upload")}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Log in
            </Link>
            <Link
              href="/"
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Back to Browse
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Upload</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload an MP4 via a presigned MinIO URL.
        </p>
      </div>

      {error ? (
        <div className={cx(ui.banner.base, ui.banner.error, "p-5")}>
          <div className="font-medium">Upload error</div>
          <div className="mt-1 text-muted-foreground">{error}</div>
        </div>
      ) : null}

      <div className="rounded-2xl border border-border bg-surface p-5">
        <div className="grid gap-4">
          <label className="grid gap-2">
            <span className="text-sm font-medium">Title</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="My first upload"
              className={ui.control.base}
              disabled={busy}
            />
          </label>

          <label className="grid gap-2">
            <span className="text-sm font-medium">Description</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional"
              className={cx(ui.control.base, "min-h-24 resize-y")}
              disabled={busy}
            />
          </label>

          <label className="grid gap-2">
            <span className="text-sm font-medium">MP4 file</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              disabled={busy}
              className="sr-only"
            />
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                {file ? "Change file" : "Choose MP4"}
              </button>
              <div className="text-xs text-muted-foreground">
                {file ? (
                  <>
                    Selected: <span className="text-foreground">{file.name}</span> (
                    {Math.round(file.size / 1024)} KB)
                  </>
                ) : (
                  <>No file selected.</>
                )}
              </div>
            </div>
            {file ? (
              <div className="text-xs text-muted-foreground">
                Tip: if upload stalls, keep this tab open and avoid switching networks.
              </div>
            ) : null}
          </label>

          <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
            <div className="font-medium text-foreground">Unlisted by default</div>
            <div className="mt-1">
              Your upload stays <span className="text-foreground">unlisted</span> until an admin publishes it.
              You can always share the direct watch URL.
            </div>
            {isAdmin ? (
              <div className="mt-3">
                <Link
                  href="/admin?mode=videos"
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                >
                  Publish in Admin
                </Link>
              </div>
            ) : null}
          </div>

          {busy ? (
            <div className="grid gap-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Uploading…</span>
                <span>{progress ?? 0}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-accent"
                  style={{ width: `${progress ?? 0}%` }}
                />
              </div>
              <div className="text-xs text-muted-foreground">
                Keep this tab open until completion.
              </div>
            </div>
          ) : null}

          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => onSubmit().catch((e) => setError(String(e)))}
            className={cx(ui.button.base, ui.button.primary, ui.button.md)}
          >
            Upload
          </button>
        </div>
      </div>
    </div>
  );
}
