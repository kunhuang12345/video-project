"use client";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem } from "@/lib/groupModels";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";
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
  bannerUrl?: string | null;
  bio?: string | null;
  links?: unknown;
  featuredVideoId?: string | null;
  featuredPlaylistId?: string | null;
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
const ALLOWED_BANNER_TYPES = ALLOWED_AVATAR_TYPES;
const BANNER_MAX_BYTES = 8_000_000;
const PROFILE_LINK_LIMIT = 5;

type ProfileLink = { label: string; url: string };

function normalizeLinks(raw: unknown): ProfileLink[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((it): ProfileLink[] => {
      if (typeof it === "string") {
        const url = it.trim();
        if (!url) return [];
        return [{ label: "", url }];
      }
      if (!it || typeof it !== "object") return [];
      const obj = it as Record<string, unknown>;
      const url = typeof obj.url === "string" ? obj.url.trim() : "";
      if (!url) return [];
      const label = typeof obj.label === "string" ? obj.label.trim() : "";
      return [{ label, url }];
    })
    .slice(0, PROFILE_LINK_LIMIT);
}

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function parseVideoId(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "watch" && parts[1]) {
      return decodeURIComponent(parts[1]);
    }
  } catch {
    // ignore
  }

  return trimmed;
}

function decodePlaylistName(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const raw = (data as Record<string, unknown>).name;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

function decodePlaylistDescription(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const raw = (data as Record<string, unknown>).description;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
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
  const [bio, setBio] = useState("");
  const [links, setLinks] = useState<ProfileLink[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);

  const [featuredVideoId, setFeaturedVideoId] = useState<string | null>(null);
  const [featuredDraft, setFeaturedDraft] = useState("");
  const [featuredSaving, setFeaturedSaving] = useState(false);
  const [featuredVideo, setFeaturedVideo] = useState<VideoListItem | null>(null);
  const [featuredVideoError, setFeaturedVideoError] = useState<string | null>(null);

  const [myGroups, setMyGroups] = useState<GroupListItem[]>([]);
  const [myGroupsLoading, setMyGroupsLoading] = useState(false);
  const [myGroupsError, setMyGroupsError] = useState<string | null>(null);

  const [featuredPlaylistId, setFeaturedPlaylistId] = useState<string | null>(null);
  const [featuredPlaylistDraftId, setFeaturedPlaylistDraftId] = useState("");
  const [featuredPlaylistSaving, setFeaturedPlaylistSaving] = useState(false);
  const [featuredPlaylistName, setFeaturedPlaylistName] = useState<string | null>(null);
  const [featuredPlaylistDescription, setFeaturedPlaylistDescription] = useState<string | null>(null);
  const [featuredPlaylistItems, setFeaturedPlaylistItems] = useState<VideoListItem[] | null>(null);
  const [featuredPlaylistError, setFeaturedPlaylistError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [uploadingBanner, setUploadingBanner] = useState(false);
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
        setBio(typeof loadedMe.bio === "string" ? loadedMe.bio : "");
        setLinks(normalizeLinks(loadedMe.links));
        setFeaturedVideoId(typeof loadedMe.featuredVideoId === "string" ? loadedMe.featuredVideoId : null);
        const nextFeaturedPlaylistId =
          typeof loadedMe.featuredPlaylistId === "string" ? loadedMe.featuredPlaylistId : null;
        setFeaturedPlaylistId(nextFeaturedPlaylistId);
        setFeaturedPlaylistDraftId(nextFeaturedPlaylistId ?? "");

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

  useEffect(() => {
    if (!authHeader) return;

    const ac = new AbortController();
    (async () => {
      try {
        setMyGroups([]);
        setMyGroupsError(null);
        setMyGroupsLoading(true);

        const res = await fetch(apiPath("/v1/me/groups?limit=100"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          router.replace(loginHref("/profile"));
          return;
        }

        if (!res.ok) throw new Error(`Playlists load failed: ${res.status}`);
        setMyGroups(extractGroupItems((await res.json()) as unknown));
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setMyGroupsError((e as Error).message || "Failed to load playlists");
      } finally {
        setMyGroupsLoading(false);
      }
    })();

    return () => ac.abort();
  }, [authHeader, router]);

  useEffect(() => {
    setFeaturedVideo(null);
    setFeaturedVideoError(null);

    if (!featuredVideoId) return;

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(featuredVideoId)}`), {
          signal: ac.signal,
          headers: { accept: "application/json" },
        });
        if (!res.ok) {
          if (res.status === 404) {
            setFeaturedVideo(null);
            setFeaturedVideoError("Featured video not found.");
            return;
          }
          throw new Error(`Featured video failed: ${res.status}`);
        }

        const data = (await res.json()) as unknown;
        const first = extractVideoItems({ items: [data] })[0] ?? null;
        if (!first) {
          setFeaturedVideoError("Featured video failed: bad response.");
          return;
        }
        setFeaturedVideo(first);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setFeaturedVideoError((e as Error).message || "Featured video failed");
        }
      }
    })();

    return () => ac.abort();
  }, [featuredVideoId]);

  useEffect(() => {
    setFeaturedPlaylistName(null);
    setFeaturedPlaylistDescription(null);
    setFeaturedPlaylistItems(null);
    setFeaturedPlaylistError(null);

    if (!featuredPlaylistId) return;

    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(
          apiPath(`/v1/groups/${encodeURIComponent(featuredPlaylistId)}?limit=6`),
          { signal: ac.signal, headers: { accept: "application/json" } },
        );

        if (!res.ok) {
          if (res.status === 404) {
            setFeaturedPlaylistError("Featured playlist not found.");
            return;
          }
          throw new Error(`Featured playlist failed: ${res.status}`);
        }

        const data = (await res.json()) as unknown;
        setFeaturedPlaylistName(decodePlaylistName(data));
        setFeaturedPlaylistDescription(decodePlaylistDescription(data));
        setFeaturedPlaylistItems(extractVideoItems(data));
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setFeaturedPlaylistError((e as Error).message || "Featured playlist failed");
        }
      }
    })();

    return () => ac.abort();
  }, [featuredPlaylistId]);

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

  const saveFeaturedVideo = useCallback(
    async (nextVideoId: string | null) => {
      if (!authHeader) return;
      if (featuredSaving) return;

      setFeaturedSaving(true);
      setError(null);
      setNotice(null);
      try {
        const res = await fetch(apiPath("/v1/profile/me"), {
          method: "PATCH",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ featuredVideoId: nextVideoId }),
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          router.replace(loginHref("/profile"));
          return;
        }
        if (!res.ok) throw new Error(`Save failed: ${res.status}`);

        setFeaturedVideoId(nextVideoId);
        setMe((prev) => (prev ? { ...prev, featuredVideoId: nextVideoId } : prev));
        setFeaturedDraft("");
        setNotice("Featured video updated.");
      } catch (e) {
        setError((e as Error).message || "Featured video update failed");
      } finally {
        setFeaturedSaving(false);
      }
    },
    [authHeader, featuredSaving, router],
  );

  const saveFeaturedPlaylist = useCallback(
    async (nextPlaylistId: string | null) => {
      if (!authHeader) return;
      if (featuredPlaylistSaving) return;

      setFeaturedPlaylistSaving(true);
      setError(null);
      setNotice(null);
      try {
        const res = await fetch(apiPath("/v1/profile/me"), {
          method: "PATCH",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ featuredPlaylistId: nextPlaylistId }),
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          router.replace(loginHref("/profile"));
          return;
        }

        if (!res.ok) {
          const canFallback = res.status === 400 || res.status === 422;
          if (canFallback) {
            setError("Featured playlist must be public/unlisted and contain at least one published video.");
            return;
          }
          throw new Error(`Save failed: ${res.status}`);
        }

        setFeaturedPlaylistId(nextPlaylistId);
        setFeaturedPlaylistDraftId(nextPlaylistId ?? "");
        setMe((prev) => (prev ? { ...prev, featuredPlaylistId: nextPlaylistId } : prev));
        setNotice("Featured playlist updated.");
      } catch (e) {
        setError((e as Error).message || "Featured playlist update failed");
      } finally {
        setFeaturedPlaylistSaving(false);
      }
    },
    [authHeader, featuredPlaylistSaving, router],
  );

  const saveProfile = useCallback(async () => {
    if (!authHeader || savingProfile) return;
    setSavingProfile(true);
    setError(null);
    setNotice(null);

    try {
      const fullBody = {
        displayName: displayName.trim() || null,
        bio: bio.trim() || null,
        links: links
          .map((it) => ({ label: it.label.trim() || null, url: it.url.trim() || null }))
          .filter((it) => Boolean(it.url))
          .slice(0, PROFILE_LINK_LIMIT),
      };

      const requestedExtendedFields =
        Boolean(fullBody.bio) || (fullBody.links?.length ?? 0) > 0;

      let noticeOverride: string | null = null;
      const res = await fetch(apiPath("/v1/profile/me"), {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify(fullBody),
      });
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        router.replace(loginHref("/profile"));
        return;
      }

      if (!res.ok) {
        const canFallback = res.status === 400 || res.status === 422;

        if (canFallback) {
          const fallbackRes = await fetch(apiPath("/v1/profile/me"), {
            method: "PATCH",
            headers: {
              "content-type": "application/json",
              accept: "application/json",
              Authorization: authHeader,
            },
            body: JSON.stringify({ displayName: fullBody.displayName }),
          });

          if (fallbackRes.status === 401 || fallbackRes.status === 403) {
            clearStoredAuthToken();
            router.replace(loginHref("/profile"));
            return;
          }

          if (!fallbackRes.ok) {
            throw new Error(`Save failed: ${res.status}`);
          }

          noticeOverride = requestedExtendedFields
            ? "Saved display name. Bio/links aren’t available yet on this server."
            : "Profile saved.";
        } else {
          throw new Error(`Save failed: ${res.status}`);
        }
      }

      const json = (await res.json().catch(() => null)) as unknown;
      const updated =
        json && typeof json === "object" && "userId" in (json as Record<string, unknown>)
          ? (json as ProfileMe)
          : null;

      if (updated?.email) {
        setMe(updated);
        setDisplayName(updated.displayName?.trim() ?? "");
        setBio(typeof updated.bio === "string" ? updated.bio : bio);
        setLinks(normalizeLinks(updated.links ?? links));
      } else {
        const meRes = await fetch(apiPath("/v1/profile/me"), {
          headers: { accept: "application/json", Authorization: authHeader },
        });
        if (meRes.ok) {
          const refreshed = (await meRes.json()) as ProfileMe;
          setMe(refreshed);
          setDisplayName(refreshed.displayName?.trim() ?? "");
          setBio(typeof refreshed.bio === "string" ? refreshed.bio : "");
          setLinks(normalizeLinks(refreshed.links));
        }
      }
      setNotice(noticeOverride ?? "Profile saved.");
    } catch (e) {
      setError((e as Error).message || "Save failed");
    } finally {
      setSavingProfile(false);
    }
  }, [authHeader, bio, displayName, links, router, savingProfile]);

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

  const uploadBanner = useCallback(async () => {
    if (!authHeader || uploadingBanner) return;
    if (!bannerFile) return;

    setUploadingBanner(true);
    setError(null);
    setNotice(null);

    try {
      const contentType = bannerFile.type;
      if (!ALLOWED_BANNER_TYPES.has(contentType)) {
        throw new Error("Unsupported banner type. Use WebP or JPEG.");
      }
      if (bannerFile.size > BANNER_MAX_BYTES) {
        throw new Error(`Banner is too large (max ${Math.floor(BANNER_MAX_BYTES / 1_000_000)}MB).`);
      }

      const uploadUrlRes = await fetch(apiPath("/v1/profile/banner-upload-url"), {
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
      if (uploadUrlRes.status === 404) throw new Error("NOT_AVAILABLE");
      if (!uploadUrlRes.ok) throw new Error(`Banner upload-url failed: ${uploadUrlRes.status}`);

      const upload = (await uploadUrlRes.json()) as AvatarUploadUrlResponse;
      if (!upload.url || !upload.uploadId) throw new Error("Banner upload-url missing fields.");

      const putRes = await fetch(upload.url, {
        method: "PUT",
        headers: { "content-type": contentType },
        body: bannerFile,
      });
      if (!putRes.ok) throw new Error(`Banner PUT failed: ${putRes.status}`);

      const completeRes = await fetch(apiPath("/v1/profile/banner-upload-complete"), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ uploadId: upload.uploadId }),
      });

      if (completeRes.status === 404) throw new Error("NOT_AVAILABLE");
      if (!completeRes.ok) throw new Error(`Banner finalize failed: ${completeRes.status}`);

      const meRes = await fetch(apiPath("/v1/profile/me"), {
        headers: { accept: "application/json", Authorization: authHeader },
      });
      if (meRes.ok) {
        const refreshed = (await meRes.json()) as ProfileMe;
        setMe(refreshed);
      }

      setBannerFile(null);
      setNotice("Banner updated.");
    } catch (e) {
      const msg = (e as Error).message;
      setError(
        msg === "NOT_AVAILABLE"
          ? "Banner upload isn’t available yet on this server."
          : msg || "Banner upload failed",
      );
    } finally {
      setUploadingBanner(false);
    }
  }, [authHeader, bannerFile, router, uploadingBanner]);

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className={cx("h-8 w-56", ui.skeleton)} />
        <div className={cx("h-72", ui.skeleton)} />
        <div className={cx("h-56", ui.skeleton)} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className={cx(ui.banner.base, ui.banner.error, "p-5")}>
          <div className="text-sm font-medium">Profile error</div>
          <div className="mt-1 text-sm text-muted-foreground">{error}</div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => location.reload()}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Reload
            </button>
            <Link
              href="/"
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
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
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Library
          </Link>
          {isAdmin ? (
            <Link
              href="/admin"
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Open Admin
            </Link>
          ) : null}
          <button
            type="button"
            onClick={logout}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Log out
          </button>
        </div>
      </div>

      {notice ? (
        <div className={cx(ui.banner.base, ui.banner.success)}>{notice}</div>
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
                className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
              >
                {uploadingAvatar ? "Uploading…" : "Upload avatar"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-medium">Channel banner</div>
            <div className="mt-1 text-xs text-muted-foreground">
              WebP/JPEG, max {Math.floor(BANNER_MAX_BYTES / 1_000_000)}MB. Recommended 2048×512 (wide).
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:items-end">
            <div className="w-full overflow-hidden rounded-2xl border border-border bg-surface-2 sm:w-80">
              {me.bannerUrl ? (
                <img src={me.bannerUrl} alt="" className="h-24 w-full object-cover" />
              ) : (
                <div className="grid h-24 place-items-center text-xs text-muted-foreground">
                  No banner
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:items-end">
              <input
                type="file"
                accept="image/webp,image/jpeg"
                onChange={(e) => setBannerFile(e.target.files?.[0] ?? null)}
                disabled={uploadingBanner}
                className="block w-full text-xs text-muted-foreground file:mr-4 file:rounded-lg file:border-0 file:bg-accent file:px-3 file:py-2 file:text-xs file:font-medium file:text-accent-foreground hover:file:bg-accent/90"
              />
              <button
                type="button"
                disabled={!bannerFile || uploadingBanner}
                onClick={() => uploadBanner().catch(() => setError("Banner upload failed"))}
                className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
              >
                {uploadingBanner ? "Uploading…" : "Upload banner"}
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
              className={ui.control.base}
            />
          </label>

          <label className="grid gap-2">
            <span className="text-sm font-medium">Bio</span>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell viewers about your channel…"
              disabled={savingProfile}
              rows={4}
              className={cx(ui.control.base, "resize-y")}
            />
          </label>

          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">Links</span>
              <span className="text-xs text-muted-foreground">Up to {PROFILE_LINK_LIMIT}</span>
            </div>

            <div className="grid gap-3">
              {links.length === 0 ? (
                <div className="text-xs text-muted-foreground">No links added yet.</div>
              ) : null}

              {links.map((it, idx) => (
                <div key={idx} className="grid gap-2 rounded-xl border border-border bg-surface-2/40 p-3 sm:grid-cols-5">
                  <label className="grid gap-1 sm:col-span-2">
                    <span className="text-xs font-medium text-muted-foreground">Label</span>
                    <input
                      value={it.label}
                      onChange={(e) =>
                        setLinks((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, label: e.target.value } : p)),
                        )
                      }
                      disabled={savingProfile}
                      className={ui.control.base}
                      placeholder="Website"
                    />
                  </label>
                  <label className="grid gap-1 sm:col-span-3">
                    <span className="text-xs font-medium text-muted-foreground">URL</span>
                    <input
                      value={it.url}
                      onChange={(e) =>
                        setLinks((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, url: e.target.value } : p)),
                        )
                      }
                      disabled={savingProfile}
                      className={ui.control.base}
                      placeholder="https://example.com"
                    />
                  </label>
                  <div className="sm:col-span-5 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setLinks((prev) => prev.filter((_, i) => i !== idx))
                      }
                      disabled={savingProfile}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}

              <div>
                <button
                  type="button"
                  onClick={() =>
                    setLinks((prev) =>
                      prev.length >= PROFILE_LINK_LIMIT
                        ? prev
                        : [...prev, { label: "", url: "" }],
                    )
                  }
                  disabled={savingProfile || links.length >= PROFILE_LINK_LIMIT}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                >
                  Add link
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => saveProfile().catch(() => setError("Save failed"))}
            disabled={savingProfile}
            className={cx("w-fit", ui.button.base, ui.button.primary, ui.button.sm)}
          >
            {savingProfile ? "Saving…" : "Save profile"}
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-5">
        <div className="text-sm font-medium">Featured video</div>
        <div className="mt-1 text-xs text-muted-foreground">
          Pin a published video at the top of your channel.
        </div>

        <div className="mt-4 grid gap-3">
          {featuredVideoId ? (
            <div className="rounded-2xl border border-border bg-surface-2 p-4">
              <div className="text-xs text-muted-foreground">Current</div>
              <div className="mt-2">
                {featuredVideo ? (
                  <VideoCard
                    video={featuredVideo}
                    href={`/watch/${encodeURIComponent(featuredVideo.videoId)}`}
                    showStatus={false}
                  />
                ) : (
                  <div className="text-sm text-muted-foreground">
                    {featuredVideoError ?? "Loading…"}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
              No featured video set.
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-5">
            <label className="grid gap-2 sm:col-span-4">
              <span className="text-xs font-medium text-muted-foreground">Set featured video</span>
              <input
                value={featuredDraft}
                onChange={(e) => setFeaturedDraft(e.target.value)}
                className={ui.control.base}
                placeholder="Paste /watch/&lt;id&gt; link or videoId…"
                disabled={featuredSaving}
              />
            </label>
            <div className="flex gap-2 sm:col-span-1 sm:items-end">
              <button
                type="button"
                onClick={() => {
                  const nextId = parseVideoId(featuredDraft);
                  if (!nextId) {
                    setError("Paste a watch URL or a videoId.");
                    return;
                  }
                  void saveFeaturedVideo(nextId);
                }}
                disabled={featuredSaving}
                className={cx(ui.button.base, ui.button.primary, ui.button.sm, "flex-1")}
              >
                {featuredSaving ? "Saving…" : "Set"}
              </button>
              <button
                type="button"
                onClick={() => void saveFeaturedVideo(null)}
                disabled={featuredSaving || !featuredVideoId}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm, "flex-1")}
              >
                Clear
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-5">
        <div className="text-sm font-medium">Featured playlist</div>
        <div className="mt-1 text-xs text-muted-foreground">
          Show one public/unlisted playlist at the top of your channel.
        </div>

        <div className="mt-4 grid gap-3">
          {featuredPlaylistId ? (
            <div className="rounded-2xl border border-border bg-surface-2 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">Current</div>
                  <div className="mt-1 truncate text-sm font-semibold">
                    {featuredPlaylistName ?? "Featured playlist"}
                  </div>
                </div>
                <Link
                  href={`/playlists/${encodeURIComponent(featuredPlaylistId)}`}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                >
                  Open
                </Link>
              </div>

              {featuredPlaylistDescription ? (
                <div className="mt-2 text-sm text-muted-foreground whitespace-pre-wrap">
                  {featuredPlaylistDescription}
                </div>
              ) : null}

              {featuredPlaylistItems ? (
                featuredPlaylistItems.length > 0 ? (
                  <div className="mt-3 flex gap-4 overflow-x-auto pb-2">
                    {featuredPlaylistItems.slice(0, 4).map((v) => (
                      <div key={v.videoId} className="w-72 shrink-0">
                        <VideoCard
                          video={v}
                          href={`/watch/${encodeURIComponent(v.videoId)}?groupId=${encodeURIComponent(featuredPlaylistId)}`}
                          showStatus={false}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3 text-sm text-muted-foreground">
                    No published videos available.
                  </div>
                )
              ) : featuredPlaylistError ? (
                <div className="mt-3 text-sm text-muted-foreground">{featuredPlaylistError}</div>
              ) : (
                <div className={cx("mt-3 h-32", ui.skeleton)} />
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-muted-foreground">
              No featured playlist set.
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-5">
            <label className="grid gap-2 sm:col-span-4">
              <span className="text-xs font-medium text-muted-foreground">Choose playlist</span>
              <select
                value={featuredPlaylistDraftId}
                onChange={(e) => setFeaturedPlaylistDraftId(e.target.value)}
                className={cx(ui.control.base, "h-10")}
                disabled={featuredPlaylistSaving || myGroupsLoading}
                aria-label="Featured playlist"
              >
                <option value="">None</option>
                {myGroups
                  .filter((g) => {
                    if (g.hiddenAt) return false;
                    if (g.visibility !== "public" && g.visibility !== "unlisted") return false;
                    const count =
                      typeof g.publishedCount === "number" ? g.publishedCount : Number(g.publishedCount);
                    if (!Number.isFinite(count) || count <= 0) return false;
                    return true;
                  })
                  .map((g) => (
                    <option key={g.groupId} value={g.groupId}>
                      {g.name}
                    </option>
                  ))}
              </select>
            </label>
            <div className="flex gap-2 sm:col-span-1 sm:items-end">
              <button
                type="button"
                onClick={() => void saveFeaturedPlaylist(featuredPlaylistDraftId || null)}
                disabled={featuredPlaylistSaving}
                className={cx(ui.button.base, ui.button.primary, ui.button.sm, "flex-1")}
              >
                {featuredPlaylistSaving ? "Saving…" : "Set"}
              </button>
              <button
                type="button"
                onClick={() => void saveFeaturedPlaylist(null)}
                disabled={featuredPlaylistSaving || !featuredPlaylistId}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm, "flex-1")}
              >
                Clear
              </button>
            </div>
          </div>

          {myGroupsError ? (
            <div className="text-xs text-muted-foreground">Couldn’t load playlists. {myGroupsError}</div>
          ) : null}
          {myGroupsLoading ? <div className="text-xs text-muted-foreground">Loading playlists…</div> : null}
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
              className={ui.control.base}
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
              className={ui.control.base}
              autoComplete="new-password"
            />
          </label>

          <button
            type="button"
            onClick={() => changePassword().catch(() => setError("Change password failed"))}
            disabled={savingPassword}
            className={cx("w-fit", ui.button.base, ui.button.primary, ui.button.sm)}
          >
            {savingPassword ? "Updating…" : "Update password"}
          </button>
        </div>
      </section>
    </div>
  );
}
