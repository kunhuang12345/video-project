"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem } from "@/lib/groupModels";
import { addRecentUpload, readRecentUploads, type RecentUpload } from "@/lib/recentUploads";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";

const DEFAULT_VIDEO_UPLOAD_MAX_BYTES = 2_000_000_000; // 2GB
const VIDEO_UPLOAD_MAX_BYTES = (() => {
  const raw = process.env.NEXT_PUBLIC_VIDEO_UPLOAD_MAX_BYTES;
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_VIDEO_UPLOAD_MAX_BYTES;
})();

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  const precision = i >= 2 ? 1 : 0;
  return `${n.toFixed(precision)}${units[i]}`;
}

function pickVideoContentType(file: File): string | null {
  const fromType = file.type?.trim().toLowerCase();
  if (fromType && /^video\/[a-z0-9!#$&^_.+-]+$/i.test(fromType)) return fromType;

  const name = file.name?.trim().toLowerCase();
  const ext = name ? name.match(/\.([a-z0-9]+)$/i)?.[1] : null;
  if (!ext) return null;
  if (ext === "mp4") return "video/mp4";
  if (ext === "webm") return "video/webm";
  if (ext === "mov") return "video/quicktime";
  if (ext === "mkv") return "video/x-matroska";
  if (ext === "m4v") return "video/x-m4v";
  if (ext === "avi") return "video/x-msvideo";
  return null;
}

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

type CreateGroupResponse = {
  groupId: string;
  name: string;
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
  const [dragActive, setDragActive] = useState(false);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [groups, setGroups] = useState<GroupListItem[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);

  const [createGroupName, setCreateGroupName] = useState("");
  const [createGroupBusy, setCreateGroupBusy] = useState(false);

  const [recentUploads, setRecentUploads] = useState<RecentUpload[]>([]);

  useEffect(() => {
    const stored = getStoredAuthToken();
    if (!stored) {
      setAuthChecked(true);
      return;
    }
    setToken(stored);
    setAuthChecked(true);
  }, []);

  useEffect(() => {
    setRecentUploads(readRecentUploads());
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

  useEffect(() => {
    if (!authHeader) {
      setGroups([]);
      setGroupsError(null);
      setGroupsLoading(false);
      return;
    }

    const ac = new AbortController();
    setGroupsLoading(true);
    setGroupsError(null);

    (async () => {
      try {
        const res = await fetch(apiPath("/v1/me/groups?limit=100"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });
        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          setGroups([]);
          return;
        }
        if (!res.ok) {
          setGroups([]);
          setGroupsError(`Failed to load groups (${res.status})`);
          return;
        }
        const data = (await res.json()) as unknown;
        setGroups(extractGroupItems(data));
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setGroups([]);
        setGroupsError((e as Error).message || "Failed to load groups");
      } finally {
        setGroupsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader]);

  const toggleGroupId = useCallback((groupId: string) => {
    setSelectedGroupIds((prev) => {
      if (prev.includes(groupId)) return prev.filter((id) => id !== groupId);
      return [...prev, groupId];
    });
  }, []);

  const onCreateGroup = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref("/upload"));
      return;
    }

    const name = createGroupName.trim();
    if (!name) {
      toast({ variant: "error", title: "Group name is required." });
      return;
    }
    if (name.length > 200) {
      toast({ variant: "error", title: "Group name is too long." });
      return;
    }

    setCreateGroupBusy(true);
    try {
      const res = await fetch(apiPath("/v1/me/groups"), {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ name }),
      });
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref("/upload"));
        router.refresh();
        return;
      }
      if (!res.ok) {
        throw new Error(`Create failed: ${res.status}`);
      }

      const created = (await res.json()) as CreateGroupResponse;
      if (!created.groupId) throw new Error("Create failed: missing groupId");

      const next: GroupListItem = { groupId: created.groupId, name: created.name || name };
      setGroups((prev) => [next, ...prev.filter((g) => g.groupId !== next.groupId)]);
      setSelectedGroupIds((prev) => (prev.includes(next.groupId) ? prev : [...prev, next.groupId]));
      setCreateGroupName("");
      toast({ variant: "success", title: "Group created." });
    } catch (e) {
      const message = (e as Error).message || "Failed to create group";
      setGroupsError(message);
      toast({ variant: "error", title: "Create group failed.", description: message });
    } finally {
      setCreateGroupBusy(false);
    }
  }, [authHeader, createGroupName, router, toast]);

  const canSubmit = useMemo(() => {
    if (busy) return false;
    if (!file) return false;
    return true;
  }, [busy, file]);

  const validateFile = useCallback((f: File | null): string | null => {
    if (!f) return "Please choose a video file.";
    const contentType = pickVideoContentType(f);
    if (!contentType) return "Please choose a video file. MP4 recommended.";
    if (f.size <= 0) return "File is empty.";
    if (f.size > VIDEO_UPLOAD_MAX_BYTES) {
      return `File too large (max ${formatBytes(VIDEO_UPLOAD_MAX_BYTES)}).`;
    }
    return null;
  }, []);

  const onPickFile = useCallback(
    (next: File | null) => {
      setDragActive(false);
      setError(null);
      const err = validateFile(next);
      if (err) {
        setFile(null);
        toast({ variant: "error", title: err });
        return;
      }
      if (next) {
        setFile(next);
        if (!title.trim()) {
          const base = next.name.replace(/\.[^.]+$/, "").trim();
          if (base) setTitle(base);
        }
      } else {
        setFile(null);
      }
    },
    [title, toast, validateFile],
  );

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
    const uploadFile = file as File;
    const contentType = pickVideoContentType(uploadFile);
    if (!contentType) throw new Error("Please choose a video file.");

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
        body: JSON.stringify({ contentType }),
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
      await putWithProgress({
        url: upload.url,
        file: uploadFile,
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

      setRecentUploads(addRecentUpload({ videoId, title: safeTitle }));

      // 5) optionally add to groups (best-effort; can be edited later)
      if (selectedGroupIds.length > 0) {
        const ops = await Promise.allSettled(
          selectedGroupIds.map(async (groupId) => {
            const res = await fetch(
              apiPath(
                `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(videoId)}`,
              ),
              {
                method: "PUT",
                headers: { accept: "application/json", Authorization: authHeader },
              },
            );
            return { groupId, status: res.status, ok: res.ok };
          }),
        );

        const unauthorized = ops.some(
          (r) =>
            r.status === "fulfilled" && (r.value.status === 401 || r.value.status === 403),
        );
        if (unauthorized) {
          clearStoredAuthToken();
          setToken(null);
          router.replace(loginHref("/upload"));
          router.refresh();
          return;
        }

        const failed = ops.filter((r) => r.status === "rejected" || (r.status === "fulfilled" && !r.value.ok)).length;
        if (failed > 0) {
          toast({
            variant: "error",
            title: "Some groups failed to update.",
            description: "You can manage group membership later from My groups or Watch.",
          });
        }
      }

      // 5) go watch
      toast({
        variant: "success",
        title: "Upload complete.",
        description: "Your video is unlisted by default until an admin publishes it.",
      });
      router.push(`/upload/complete?videoId=${encodeURIComponent(videoId)}`);
      router.refresh();
    } catch (e) {
      const message = (e as Error).message || "Upload failed";
      setError(message);
      toast({ variant: "error", title: "Upload failed.", description: message });
      setBusy(false);
      return;
    }
  }, [authHeader, description, file, router, selectedGroupIds, title, toast, validateFile]);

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
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Upload</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload a video via a presigned URL.
        </p>
      </div>

      {error ? (
        <div className={cx(ui.banner.base, ui.banner.error, "p-5")}>
          <div className="font-medium">Upload error</div>
          <div className="mt-1 text-muted-foreground">{error}</div>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[2fr,1fr] lg:items-start">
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
              <span className="text-sm font-medium">Video file</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
                disabled={busy}
                className="sr-only"
              />
              <div
                className={cx(
                  "rounded-2xl border border-dashed p-4 transition",
                  dragActive
                    ? "border-accent bg-accent/10"
                    : "border-border bg-surface-2",
                )}
                onDragEnter={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!busy) setDragActive(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!busy) setDragActive(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!busy) setDragActive(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (busy) return;
                  const dropped = e.dataTransfer?.files?.[0] ?? null;
                  onPickFile(dropped);
                }}
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={busy}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                  >
                    {file ? "Change file" : "Choose video"}
                  </button>
                  <div className="text-xs text-muted-foreground">
                    {file ? (
                      <>
                        Selected:{" "}
                        <span className="text-foreground">{file.name}</span> (
                        {formatBytes(file.size)})
                      </>
                    ) : (
                      <>Drag & drop a video here, or choose a file.</>
                    )}
                  </div>
                </div>
              </div>
              {file ? (
                <div className="text-xs text-muted-foreground">
                  MP4 recommended for best playback compatibility. If upload stalls, keep
                  this tab open and avoid switching networks.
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

        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-surface p-5">
            <div>
              <div className="text-sm font-medium">Add to group (optional)</div>
              <div className="mt-1 text-xs text-muted-foreground">
                Select groups to add this upload after completion.
              </div>
            </div>

            {groupsLoading ? (
              <div className={cx("mt-4 h-24", ui.skeleton)} />
            ) : groupsError ? (
              <div className={cx(ui.banner.base, ui.banner.error, "mt-4")}>
                <div className="font-medium">Couldn’t load groups</div>
                <div className="mt-1 text-muted-foreground">{groupsError}</div>
              </div>
            ) : null}

            {!groupsLoading && groups.length > 0 ? (
              <div className="mt-4 max-h-60 space-y-2 overflow-auto pr-2">
                {groups.map((g) => (
                  <label key={g.groupId} className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-surface-2 px-3 py-2">
                    <input
                      type="checkbox"
                      className={ui.control.checkbox}
                      checked={selectedGroupIds.includes(g.groupId)}
                      onChange={() => toggleGroupId(g.groupId)}
                      disabled={busy}
                    />
                    <span className="text-sm text-foreground">{g.name}</span>
                  </label>
                ))}
              </div>
            ) : !groupsLoading ? (
              <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                No groups yet. Create one to start organizing uploads.
              </div>
            ) : null}

            <div className="mt-4 grid gap-2">
              <label className="grid gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Create group
                </span>
                <input
                  value={createGroupName}
                  onChange={(e) => setCreateGroupName(e.target.value)}
                  placeholder="New group name…"
                  className={ui.control.base}
                  disabled={busy || createGroupBusy}
                />
              </label>
              <button
                type="button"
                onClick={() => onCreateGroup().catch(() => {})}
                disabled={busy || createGroupBusy}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                {createGroupBusy ? "Creating…" : "Create"}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-5">
            <div>
              <div className="text-sm font-medium">Recent uploads (this device)</div>
              <div className="mt-1 text-xs text-muted-foreground">
                Last 5 uploads saved locally for quick access.
              </div>
            </div>

            {recentUploads.length === 0 ? (
              <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
                No recent uploads yet.
              </div>
            ) : (
              <div className="mt-4 space-y-2">
                {recentUploads.map((u) => (
                  <Link
                    key={u.videoId}
                    href={`/watch/${encodeURIComponent(u.videoId)}`}
                    className="block rounded-xl border border-border bg-surface-2 p-3 transition hover:bg-surface hover:text-foreground"
                  >
                    <div className="text-sm font-medium text-foreground">{u.title}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      /watch/{u.videoId}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
