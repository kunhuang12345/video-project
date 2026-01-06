"use client";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { apiPath } from "@/lib/apiBasePath";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";

type ProfileMe = {
  userId: string;
  email: string;
  displayName?: string | null;
  avatarUrl?: string | null;
};

type AuthMe = {
  user: {
    userId: string;
    email: string;
    isAdmin?: boolean;
    is_admin?: boolean;
  };
};

type AvatarUploadUrlResponse = {
  uploadId: string;
  url: string;
  expiresAt: string;
  method?: "PUT";
  bucket?: string;
  objectKey?: string;
};

const ALLOWED_AVATAR_TYPES = new Set([
  "image/webp",
  "image/jpeg",
]);

const AVATAR_MAX_BYTES = 5_000_000;
const AVATAR_MAX_DIMENSION = 512;

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

async function maybeCompressAvatar(file: File): Promise<{ blob: Blob; contentType: string }> {
  if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
    throw new Error("Unsupported avatar type. Use WebP or JPEG.");
  }

  // If the file is already within the byte cap, skip re-encode to avoid quality loss.
  if (file.size <= AVATAR_MAX_BYTES) {
    return { blob: file, contentType: file.type };
  }

  // Best-effort client-side resize/compress (Option A). If unsupported, keep original and let API enforce.
  const createBitmap = (globalThis as unknown as { createImageBitmap?: typeof createImageBitmap })
    .createImageBitmap;
  if (!createBitmap) return { blob: file, contentType: file.type };

  const bitmap = await createBitmap(file);
  try {
    const scale = Math.min(
      1,
      AVATAR_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height),
    );
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { blob: file, contentType: file.type };
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const tryEncode = async (
      type: string,
      quality: number,
    ): Promise<Blob | null> =>
      new Promise((resolve) => {
        canvas.toBlob(
          (b) => resolve(b),
          type,
          quality,
        );
      });

    // Prefer WebP when supported.
    const candidates: Array<{ type: string; quality: number }> = [
      { type: "image/webp", quality: 0.85 },
      { type: "image/webp", quality: 0.75 },
      { type: "image/jpeg", quality: 0.85 },
      { type: "image/jpeg", quality: 0.75 },
    ];

    for (const c of candidates) {
      const encoded = await tryEncode(c.type, c.quality);
      if (!encoded) continue;
      if (encoded.size <= AVATAR_MAX_BYTES) return { blob: encoded, contentType: c.type };
    }

    // Fall back to original (API will return 413 if it still exceeds).
    return { blob: file, contentType: file.type };
  } finally {
    bitmap.close();
  }
}

export default function ProfileClient() {
  const router = useRouter();

  const [token, setToken] = useState<string | null>(null);
  const authHeader = useMemo(
    () => (token ? bearerToken(token) : null),
    [token],
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<ProfileMe | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [displayName, setDisplayName] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const stored = getStoredAuthToken();
    if (!stored) {
      router.replace(loginHref("/profile"));
      return;
    }
    setToken(stored);
  }, [router]);

  useEffect(() => {
    if (!authHeader) return;
    const ac = new AbortController();

    (async () => {
      try {
        setLoading(true);
        setError(null);
        setNotice(null);

        const [meRes, authRes] = await Promise.all([
          fetch(apiPath("/v1/profile/me"), {
            signal: ac.signal,
            headers: { accept: "application/json", Authorization: authHeader },
          }),
          fetch(apiPath("/v1/auth/me"), {
            signal: ac.signal,
            headers: { accept: "application/json", Authorization: authHeader },
          }),
        ]);

        if (meRes.status === 401 || meRes.status === 403) {
          clearStoredAuthToken();
          router.replace(loginHref("/profile"));
          return;
        }
        if (!meRes.ok) throw new Error(`Profile load failed: ${meRes.status}`);

        const loadedMe = (await meRes.json()) as ProfileMe;
        setMe(loadedMe);
        setDisplayName(loadedMe.displayName?.trim() ?? "");

        if (authRes.ok) {
          const auth = (await authRes.json()) as AuthMe;
          const raw = auth?.user?.isAdmin ?? auth?.user?.is_admin;
          setIsAdmin(Boolean(raw));
        } else {
          setIsAdmin(false);
        }
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load profile");
        }
      } finally {
        setLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, router]);

  const logout = useCallback(() => {
    const currentToken = token;
    clearStoredAuthToken();
    setToken(null);
    router.replace("/");
    router.refresh();

    if (!currentToken) return;
    fetch(apiPath("/v1/auth/logout"), {
      method: "POST",
      headers: { accept: "application/json", Authorization: bearerToken(currentToken) },
    }).catch(() => {
      // ignore
    });
  }, [router, token]);

  const saveProfile = useCallback(async () => {
    if (!authHeader || savingProfile) return;
    setSavingProfile(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(apiPath("/v1/profile/me"), {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ displayName: displayName.trim() || null }),
      });
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        router.replace(loginHref("/profile"));
        return;
      }
      if (!res.ok) throw new Error(`Save failed: ${res.status}`);
      const updated = (await res.json()) as ProfileMe;
      setMe(updated);
      setDisplayName(updated.displayName?.trim() ?? "");
      setNotice("Profile saved.");
    } catch (e) {
      setError((e as Error).message || "Save failed");
    } finally {
      setSavingProfile(false);
    }
  }, [authHeader, displayName, router, savingProfile]);

  const changePassword = useCallback(async () => {
    if (!authHeader || savingPassword) return;
    setSavingPassword(true);
    setError(null);
    setNotice(null);

    try {
      if (!currentPassword || !newPassword) {
        setError("Enter your current password and a new password.");
        return;
      }

      const res = await fetch(apiPath("/v1/auth/change-password"), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      if (res.status === 401) {
        let errorCode: string | null = null;
        try {
          const body = (await res.json()) as unknown;
          if (body && typeof body === "object" && "error" in body) {
            errorCode = String((body as { error?: unknown }).error ?? "");
          }
        } catch {
          // ignore
        }

        if (errorCode === "INVALID_CREDENTIALS") {
          setError("Current password is incorrect.");
          return;
        }

        clearStoredAuthToken();
        router.replace(loginHref("/profile"));
        return;
      }
      if (res.status === 403) {
        clearStoredAuthToken();
        router.replace(loginHref("/profile"));
        return;
      }
      if (!res.ok) throw new Error(`Change password failed: ${res.status}`);

      setCurrentPassword("");
      setNewPassword("");
      setNotice("Password updated.");
    } catch (e) {
      setError((e as Error).message || "Change password failed");
    } finally {
      setSavingPassword(false);
    }
  }, [authHeader, currentPassword, newPassword, router, savingPassword]);

  const uploadAvatar = useCallback(async () => {
    if (!authHeader || uploadingAvatar) return;
    if (!avatarFile) return;

    setUploadingAvatar(true);
    setError(null);
    setNotice(null);

    try {
      const processed = await maybeCompressAvatar(avatarFile);
      const contentType = processed.contentType;
      if (!ALLOWED_AVATAR_TYPES.has(contentType)) {
        throw new Error("Unsupported avatar type. Use WebP or JPEG.");
      }

      const uploadUrlRes = await fetch(apiPath("/v1/profile/avatar-upload-url"), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ contentType }),
      });
      if (uploadUrlRes.status === 401 || uploadUrlRes.status === 403) {
        clearStoredAuthToken();
        router.replace(loginHref("/profile"));
        return;
      }
      if (!uploadUrlRes.ok) throw new Error(`Avatar upload-url failed: ${uploadUrlRes.status}`);

      const upload = (await uploadUrlRes.json()) as AvatarUploadUrlResponse;
      if (!upload.url || !upload.uploadId) throw new Error("Avatar upload-url missing fields.");

      const putRes = await fetch(upload.url, {
        method: "PUT",
        headers: { "content-type": contentType },
        body: processed.blob,
      });
      if (!putRes.ok) throw new Error(`Avatar PUT failed: ${putRes.status}`);

      const completeRes = await fetch(apiPath("/v1/profile/avatar-upload-complete"), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ uploadId: upload.uploadId }),
      });

      if (completeRes.status === 413) {
        throw new Error("Avatar is too large (max 5MB).");
      }
      if (!completeRes.ok) throw new Error(`Avatar finalize failed: ${completeRes.status}`);

      const completed = (await completeRes.json()) as { avatarUrl?: string | null };
      setMe((prev) => (prev ? { ...prev, avatarUrl: completed.avatarUrl ?? prev.avatarUrl } : prev));
      setAvatarFile(null);
      setNotice("Avatar updated.");
    } catch (e) {
      setError((e as Error).message || "Avatar upload failed");
    } finally {
      setUploadingAvatar(false);
    }
  }, [authHeader, avatarFile, router, uploadingAvatar]);

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-muted" />
        <div className="h-72 animate-pulse rounded-2xl border border-border bg-muted" />
        <div className="h-56 animate-pulse rounded-2xl border border-border bg-muted" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
          <div className="text-sm font-medium">Profile error</div>
          <div className="mt-1 text-sm text-muted-foreground">{error}</div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => location.reload()}
              className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Reload
            </button>
            <Link
              href="/"
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Browse
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!me) return null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
          <p className="mt-1 text-sm text-muted-foreground">{me.email}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/library"
            className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Library
          </Link>
          {isAdmin ? (
            <Link
              href="/admin"
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Open Admin
            </Link>
          ) : null}
          <button
            type="button"
            onClick={logout}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Log out
          </button>
        </div>
      </div>

      {notice ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-foreground">
          {notice}
        </div>
      ) : null}

      <section className="rounded-2xl border border-border bg-surface p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-medium">Avatar</div>
            <div className="mt-1 text-xs text-muted-foreground">
              WebP/JPEG, max 5MB.
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="size-12 overflow-hidden rounded-full border border-border bg-surface-2">
              {me.avatarUrl ? (
                <img src={me.avatarUrl} alt="" className="h-full w-full object-cover" />
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <input
                type="file"
                accept="image/webp,image/jpeg"
                onChange={(e) => setAvatarFile(e.target.files?.[0] ?? null)}
                disabled={uploadingAvatar}
                className="block w-full text-xs text-muted-foreground file:mr-4 file:rounded-lg file:border-0 file:bg-accent file:px-3 file:py-2 file:text-xs file:font-medium file:text-accent-foreground hover:file:bg-accent/90"
              />
              <button
                type="button"
                disabled={!avatarFile || uploadingAvatar}
                onClick={() => uploadAvatar().catch(() => setError("Avatar upload failed"))}
                className="rounded-lg bg-accent px-3 py-2 text-xs font-medium text-accent-foreground transition enabled:hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
              >
                {uploadingAvatar ? "Uploading…" : "Upload avatar"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-5">
        <div className="text-sm font-medium">Profile details</div>

        <div className="mt-4 grid gap-4">
          <label className="grid gap-2">
            <span className="text-sm font-medium">Display name</span>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Optional"
              disabled={savingProfile}
              className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>

          <button
            type="button"
            onClick={() => saveProfile().catch(() => setError("Save failed"))}
            disabled={savingProfile}
            className="w-fit rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition enabled:hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
          >
            {savingProfile ? "Saving…" : "Save profile"}
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-5">
        <div className="text-sm font-medium">Change password</div>
        <div className="mt-1 text-xs text-muted-foreground">
          Keeps the current session, revokes other sessions.
        </div>

        <div className="mt-4 grid gap-4">
          <label className="grid gap-2">
            <span className="text-sm font-medium">Current password</span>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={savingPassword}
              className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              autoComplete="current-password"
            />
          </label>
          <label className="grid gap-2">
            <span className="text-sm font-medium">New password</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={savingPassword}
              className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              autoComplete="new-password"
            />
          </label>

          <button
            type="button"
            onClick={() => changePassword().catch(() => setError("Change password failed"))}
            disabled={savingPassword}
            className="w-fit rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition enabled:hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
          >
            {savingPassword ? "Updating…" : "Update password"}
          </button>
        </div>
      </section>
    </div>
  );
}
