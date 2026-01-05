"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

type CreateVideoResponse = { videoId: string };

type UploadUrlResponse = {
  uploadId: string;
  url: string;
  expiresAt: string;
  headers?: Record<string, string>;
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

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    const fileError = validateFile(file);
    if (fileError) {
      setError(fileError);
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
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ title: safeTitle, description }),
      });
      if (!createRes.ok) throw new Error(`Create failed: ${createRes.status}`);
      const created = (await createRes.json()) as CreateVideoResponse;
      const videoId = created.videoId;
      if (!videoId) throw new Error("Create failed: missing videoId");

      // 2) request upload URL
      const upRes = await fetch(`/api/v1/videos/${encodeURIComponent(videoId)}/upload-url`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: "{}",
      });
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
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ uploadId: upload.uploadId }),
        },
      );
      if (!completeRes.ok) throw new Error(`Finalize failed: ${completeRes.status}`);

      // 5) go watch
      router.push(`/watch/${encodeURIComponent(videoId)}`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message || "Upload failed");
      setBusy(false);
      return;
    }
  }, [description, file, router, title, validateFile]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Upload</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Phase 0 supports single-shot MP4 upload via presigned MinIO URL.
        </p>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-sm">
          <div className="font-medium">Upload error</div>
          <div className="mt-1 text-zinc-200">{error}</div>
        </div>
      ) : null}

      <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
        <div className="grid gap-4">
          <label className="grid gap-2">
            <span className="text-sm font-medium">Title</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="My first upload"
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none placeholder:text-zinc-600 focus:border-white/25"
              disabled={busy}
            />
          </label>

          <label className="grid gap-2">
            <span className="text-sm font-medium">Description</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional"
              className="min-h-24 w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none placeholder:text-zinc-600 focus:border-white/25"
              disabled={busy}
            />
          </label>

          <label className="grid gap-2">
            <span className="text-sm font-medium">MP4 file</span>
            <input
              type="file"
              accept="video/mp4"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              disabled={busy}
              className="block w-full text-sm text-zinc-300 file:mr-4 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium file:text-zinc-950 hover:file:bg-zinc-200"
            />
            {file ? (
              <div className="text-xs text-zinc-400">
                Selected: <span className="text-zinc-200">{file.name}</span> (
                {Math.round(file.size / 1024)} KB)
              </div>
            ) : null}
          </label>

          {busy ? (
            <div className="grid gap-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Uploading…</span>
                <span>{progress ?? 0}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-white"
                  style={{ width: `${progress ?? 0}%` }}
                />
              </div>
              <div className="text-xs text-zinc-500">
                Keep this tab open until completion.
              </div>
            </div>
          ) : null}

          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => onSubmit().catch((e) => setError(String(e)))}
            className="rounded-xl bg-white px-4 py-2 text-sm font-medium text-zinc-950 enabled:hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Upload
          </button>
        </div>
      </div>
    </div>
  );
}
