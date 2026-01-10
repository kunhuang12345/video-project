"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import VideoCover from "@/app/_components/VideoCover";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { apiPath } from "@/lib/apiBasePath";
import { formatWhen } from "@/lib/formatWhen";
import { extractGroupItems, type GroupListItem } from "@/lib/groupModels";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

const PAGE_SIZE_DEFAULT = 24;
const PAGE_SIZE_OPTIONS = [24, 50, 100] as const;
const MAX_LIMIT = 100;
const BULK_MODERATION_LIMIT = 50;
const BULK_MODERATION_CONCURRENCY = 5;

type StatusFilter = "" | "uploading" | "ready" | "published" | "failed" | "deleted" | "all";
type ModerationFilter = "all" | "hidden";

type AdminMode = "videos" | "groups";

type InviteCodeItem = {
  id?: string;
  inviteCodeId?: string;
  codePrefix?: string;
  expiresAt?: string | null;
  maxUses?: number;
  usedCount?: number;
  revokedAt?: string | null;
  createdAt?: string | null;
};

type AdminUserItem = {
  userId: string;
  email: string;
  isAdmin?: boolean;
  is_admin?: boolean;
};

function statusLabel(value: string): string {
  switch (value) {
    case "uploading":
      return "Uploading";
    case "ready":
      return "Ready (Unlisted)";
    case "published":
      return "Published";
    case "failed":
      return "Failed";
    case "deleted":
      return "Deleted";
    default:
      return value || "—";
  }
}

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function extractNextCursor(data: unknown): string | null | undefined {
  if (!data || typeof data !== "object") return undefined;
  const raw = data as Record<string, unknown>;
  if (!("nextCursor" in raw)) return undefined;
  return typeof raw.nextCursor === "string" || raw.nextCursor === null
    ? (raw.nextCursor as string | null)
    : undefined;
}

function formatNumericSummary(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const entries = Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => {
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) return [];
    return [`${k}=${n}`];
  });
  return entries.length > 0 ? entries.join(", ") : null;
}

export default function AdminPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [token, setToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const authHeader = useMemo(
    () => (token ? bearerToken(token) : null),
    [token],
  );

  const [mode, setMode] = useState<AdminMode>("videos");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("");
  const [moderation, setModeration] = useState<ModerationFilter>("all");
  const [ownerEmail, setOwnerEmail] = useState("");

  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(
    PAGE_SIZE_DEFAULT,
  );

  const [page, setPage] = useState(1);
  const limit = Math.min(pageSize * page, MAX_LIMIT);

  const [videoCursor, setVideoCursor] = useState<string | null>(null);
  const [videoNextCursor, setVideoNextCursor] = useState<string | null>(null);
  const [videoCursorSupported, setVideoCursorSupported] = useState<boolean | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [items, setItems] = useState<VideoListItem[]>([]);
  const [busyById, setBusyById] = useState<Record<string, boolean>>({});
  const [hiddenByVideoId, setHiddenByVideoId] = useState<Record<string, boolean>>({});
  const [selectedById, setSelectedById] = useState<Record<string, boolean>>({});
  const [bulkBusy, setBulkBusy] = useState(false);

  const [groupItems, setGroupItems] = useState<GroupListItem[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsLoadingMore, setGroupsLoadingMore] = useState(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [groupBusyById, setGroupBusyById] = useState<Record<string, boolean>>({});
  const [groupsCursor, setGroupsCursor] = useState<string | null>(null);
  const [groupsNextCursor, setGroupsNextCursor] = useState<string | null>(null);
  const [groupsCursorSupported, setGroupsCursorSupported] = useState<boolean | null>(null);

  const [inviteCodes, setInviteCodes] = useState<InviteCodeItem[] | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteCreateBusy, setInviteCreateBusy] = useState(false);
  const [inviteMaxUses, setInviteMaxUses] = useState(1);
  const [inviteExpiresAt, setInviteExpiresAt] = useState("");
  const [lastCreatedInviteCode, setLastCreatedInviteCode] = useState<string | null>(null);

  const [adminUsers, setAdminUsers] = useState<AdminUserItem[] | null>(null);
  const [usersLoading, setUsersLoading] = useState(false);

  const modeParam = searchParams.get("mode");
  useEffect(() => {
    const raw = (modeParam ?? "").toLowerCase();
    setMode(raw === "groups" ? "groups" : "videos");
  }, [modeParam]);

  const setModeAndUrl = useCallback(
    (nextMode: AdminMode) => {
      setMode(nextMode);
      try {
        const params = new URLSearchParams(searchParams.toString());
        if (nextMode === "groups") {
          params.set("mode", "groups");
        } else {
          params.delete("mode");
        }
        const qs = params.toString();
        router.replace(qs ? `/admin?${qs}` : "/admin");
      } catch {
        router.replace(nextMode === "groups" ? "/admin?mode=groups" : "/admin");
      }
    },
    [router, searchParams],
  );

  useEffect(() => {
    const stored = getStoredAuthToken();
    if (!stored) {
      router.replace(loginHref("/admin"));
      setAuthChecked(true);
      return;
    }
    setToken(stored);
    setAuthChecked(true);
  }, [router]);

  useEffect(() => {
    setPage(1);
    setVideoCursor(null);
    setVideoNextCursor(null);
    setVideoCursorSupported(null);
    setGroupsCursor(null);
    setGroupsNextCursor(null);
    setGroupsCursorSupported(null);
    setHiddenByVideoId({});
    setSelectedById({});
    setError(null);
    setNotice(null);
  }, [mode, moderation, ownerEmail, pageSize, query, status]);

  useEffect(() => {
    if (!authHeader) return;
    if (mode !== "videos") return;
    setForbidden(false);
    setGroupsError(null);

    const ac = new AbortController();
    (async () => {
      try {
        const isCursor = videoCursorSupported === true;
        if ((isCursor && videoCursor) || (!isCursor && page > 1)) {
          setLoadingMore(true);
        } else {
          setLoading(true);
        }
        setError(null);
        setNotice(null);

        const params = new URLSearchParams();
        params.set("limit", isCursor ? String(pageSize) : String(limit));
        if (isCursor && videoCursor) params.set("cursor", videoCursor);
        if (query.trim()) params.set("q", query.trim());
        if (status) params.set("status", status);
        if (moderation !== "all") params.set("moderation", moderation);

        const res = await fetch(apiPath(`/v1/admin/videos?${params.toString()}`), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref("/admin"));
          return;
        }
        if (res.status === 403) {
          setForbidden(true);
          setItems([]);
          return;
        }
        if (!res.ok) throw new Error(`Admin list failed: ${res.status}`);

        const data = (await res.json()) as unknown;
        const next = extractNextCursor(data);
        if (videoCursorSupported === null) {
          setVideoCursorSupported(next !== undefined);
        }

        const parsed = extractVideoItems(data);
        const nextHiddenById = parsed.reduce<Record<string, boolean>>((acc, v) => {
          const raw = (v as unknown as Record<string, unknown>).hiddenAt ?? (v as unknown as Record<string, unknown>).hidden_at;
          if (raw === null) acc[v.videoId] = false;
          if (typeof raw === "string" && raw.trim()) acc[v.videoId] = true;
          return acc;
        }, {});
        if (isCursor && videoCursor) {
          setItems((prev) => [...prev, ...parsed]);
          setHiddenByVideoId((prev) => ({ ...prev, ...nextHiddenById }));
        } else {
          setItems(parsed);
          setHiddenByVideoId(nextHiddenById);
        }
        setVideoNextCursor(next ?? null);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError((e as Error).message || "Failed to load admin videos");
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    })();

    return () => ac.abort();
  }, [
    authHeader,
    limit,
    mode,
    moderation,
    page,
    pageSize,
    query,
    reloadNonce,
    router,
    status,
    videoCursor,
    videoCursorSupported,
  ]);

  useEffect(() => {
    if (!authHeader) return;
    if (mode !== "groups") return;
    setForbidden(false);

    const ac = new AbortController();
    (async () => {
      try {
        const isCursor = groupsCursorSupported === true;
        if ((isCursor && groupsCursor) || (!isCursor && page > 1)) {
          setGroupsLoadingMore(true);
        } else {
          setGroupsLoading(true);
        }
        setGroupsError(null);

        const params = new URLSearchParams();
        params.set("limit", isCursor ? String(pageSize) : String(limit));
        if (isCursor && groupsCursor) params.set("cursor", groupsCursor);
        if (query.trim()) params.set("q", query.trim());
        if (ownerEmail.trim()) params.set("ownerEmail", ownerEmail.trim());

        const res = await fetch(apiPath(`/v1/admin/groups?${params.toString()}`), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref("/admin"));
          return;
        }
        if (res.status === 403) {
          setForbidden(true);
          setGroupItems([]);
          return;
        }
        if (res.status === 404) {
          setGroupItems([]);
          setGroupsError("Admin groups endpoints aren’t available yet.");
          setGroupsNextCursor(null);
          setGroupsCursorSupported(false);
          return;
        }
        if (!res.ok) throw new Error(`Admin group list failed: ${res.status}`);

        const data = (await res.json()) as unknown;
        const next = extractNextCursor(data);
        if (groupsCursorSupported === null) {
          setGroupsCursorSupported(next !== undefined);
        }

        const parsed = extractGroupItems(data);
        if (isCursor && groupsCursor) {
          setGroupItems((prev) => [...prev, ...parsed]);
        } else {
          setGroupItems(parsed);
        }
        setGroupsNextCursor(next ?? null);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setGroupsError((e as Error).message || "Failed to load admin groups");
        }
      } finally {
        setGroupsLoading(false);
        setGroupsLoadingMore(false);
      }
    })();

    return () => ac.abort();
  }, [
    authHeader,
    limit,
    mode,
    ownerEmail,
    page,
    pageSize,
    query,
    reloadNonce,
    router,
    groupsCursor,
    groupsCursorSupported,
  ]);

  const setBusy = useCallback((videoId: string, busy: boolean) => {
    setBusyById((prev) => ({ ...prev, [videoId]: busy }));
  }, []);

  const selectedVideoIds = useMemo(
    () => Object.keys(selectedById).filter((id) => selectedById[id]),
    [selectedById],
  );

  const allLoadedSelected = useMemo(() => {
    if (items.length === 0) return false;
    return items.every((v) => Boolean(selectedById[v.videoId]));
  }, [items, selectedById]);

  const toggleSelectAllLoaded = useCallback(() => {
    if (allLoadedSelected) {
      setSelectedById({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const v of items) next[v.videoId] = true;
    setSelectedById(next);
  }, [allLoadedSelected, items]);

  const toggleSelected = useCallback((videoId: string, checked: boolean) => {
    setSelectedById((prev) => ({ ...prev, [videoId]: checked }));
  }, []);

  const runBulkVideoAction = useCallback(
    async (action: "publish" | "unpublish" | "delete") => {
      if (!authHeader) return;
      if (bulkBusy) return;
      if (selectedVideoIds.length === 0) return;

      if (action === "delete") {
        const ok = confirm(`Delete ${selectedVideoIds.length} video(s)?`);
        if (!ok) return;
      }

      setBulkBusy(true);
      setError(null);
      setNotice(null);

      const bulkPath =
        action === "publish"
          ? "/v1/admin/videos/bulk-publish"
          : action === "unpublish"
            ? "/v1/admin/videos/bulk-unpublish"
            : "/v1/admin/videos/bulk-delete";

      try {
        // Prefer bulk endpoints (Phase 7); fallback to sequential if missing.
        let usedBulk = false;
        try {
          const res = await fetch(apiPath(bulkPath), {
            method: "POST",
            headers: {
              accept: "application/json",
              "content-type": "application/json",
              Authorization: authHeader,
            },
            body: JSON.stringify({ videoIds: selectedVideoIds }),
          });

          if (res.status === 404) {
            // fallback
          } else if (res.status === 401) {
            clearStoredAuthToken();
            router.replace(loginHref("/admin"));
            return;
          } else if (res.status === 403) {
            setForbidden(true);
            return;
          } else if (!res.ok) {
            throw new Error(`Bulk ${action} failed: ${res.status}`);
          } else {
            usedBulk = true;
            const data = (await res.json()) as unknown;
            const counts =
              data && typeof data === "object" && "counts" in data
                ? ((data as { counts?: unknown }).counts as unknown)
                : null;
            const summary = formatNumericSummary(counts);
            setNotice(summary ? `Bulk ${action} complete (${summary}).` : `Bulk ${action} complete.`);
          }
        } catch (bulkErr) {
          if ((bulkErr as Error).message) throw bulkErr;
        }

        if (!usedBulk) {
          let okCount = 0;
          let failCount = 0;

          for (const videoId of selectedVideoIds) {
            setBusy(videoId, true);
            try {
              if (action === "publish") {
                const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/publish`), {
                  method: "POST",
                  headers: { accept: "application/json", Authorization: authHeader },
                });
                if (res.status === 401) {
                  clearStoredAuthToken();
                  router.replace(loginHref("/admin"));
                  return;
                }
                if (res.status === 403) {
                  setForbidden(true);
                  return;
                }
                if (!res.ok) throw new Error(`Publish failed: ${res.status}`);
              } else if (action === "unpublish") {
                const res = await fetch(apiPath(`/v1/admin/videos/${encodeURIComponent(videoId)}/unpublish`), {
                  method: "POST",
                  headers: { accept: "application/json", Authorization: authHeader },
                });
                if (res.status === 401) {
                  clearStoredAuthToken();
                  router.replace(loginHref("/admin"));
                  return;
                }
                if (res.status === 403) {
                  setForbidden(true);
                  return;
                }
                if (!res.ok) throw new Error(`Unpublish failed: ${res.status}`);
              } else {
                const res = await fetch(apiPath(`/v1/admin/videos/${encodeURIComponent(videoId)}`), {
                  method: "DELETE",
                  headers: { accept: "application/json", Authorization: authHeader },
                });
                if (res.status === 401) {
                  clearStoredAuthToken();
                  router.replace(loginHref("/admin"));
                  return;
                }
                if (res.status === 403) {
                  setForbidden(true);
                  return;
                }
                if (res.status !== 204) throw new Error(`Delete failed: ${res.status}`);
              }
              okCount += 1;
            } catch {
              failCount += 1;
            } finally {
              setBusy(videoId, false);
            }
          }

          setNotice(`Bulk ${action}: ${okCount} ok, ${failCount} failed.`);
	        }

	        setSelectedById({});
	        setPage(1);
	        setVideoCursor(null);
	        setVideoNextCursor(null);
	        setVideoCursorSupported(null);
	        setReloadNonce((n) => n + 1);
	      } catch (e) {
	        setError((e as Error).message || "Bulk action failed");
	      } finally {
        setBulkBusy(false);
      }
    },
    [authHeader, bulkBusy, router, selectedVideoIds, setBusy],
  );

  const runBulkModerationAction = useCallback(
    async (action: "hide" | "unhide") => {
      if (!authHeader) return;
      if (bulkBusy) return;
      if (selectedVideoIds.length === 0) return;

      if (selectedVideoIds.length > BULK_MODERATION_LIMIT) {
        setError(`Bulk moderation limited to ${BULK_MODERATION_LIMIT} videos at a time.`);
        return;
      }

      const reason =
        action === "hide" ? (prompt("Hide reason (optional):") ?? "").trim() : "";

      setBulkBusy(true);
      setError(null);
      setNotice(null);

      const queue = [...selectedVideoIds];
      let okCount = 0;
      let failCount = 0;

      try {
        const workers = Array.from({
          length: Math.min(BULK_MODERATION_CONCURRENCY, queue.length),
        }).map(async () => {
          while (queue.length > 0) {
            const videoId = queue.shift();
            if (!videoId) return;

            setBusy(videoId, true);
            try {
              const endpoint = `/v1/admin/videos/${encodeURIComponent(videoId)}/${action}`;
              const res = await fetch(apiPath(endpoint), {
                method: "POST",
                headers: {
                  accept: "application/json",
                  ...(action === "hide" && reason ? { "content-type": "application/json" } : {}),
                  Authorization: authHeader,
                },
                ...(action === "hide" && reason ? { body: JSON.stringify({ reason }) } : {}),
              });

              if (res.status === 401) {
                clearStoredAuthToken();
                router.replace(loginHref("/admin"));
                return;
              }
              if (res.status === 403) {
                setForbidden(true);
                return;
              }
              if (!res.ok) throw new Error(`${action} failed: ${res.status}`);

              okCount += 1;
              setHiddenByVideoId((prev) => ({ ...prev, [videoId]: action === "hide" }));
            } catch {
              failCount += 1;
            } finally {
              setBusy(videoId, false);
            }
          }
        });

        await Promise.all(workers);
      } catch (e) {
        setError((e as Error).message || "Bulk moderation failed");
      } finally {
        setBulkBusy(false);
      }

      setNotice(`Bulk ${action === "hide" ? "hide" : "restore"}: ${okCount} ok, ${failCount} failed.`);
      setSelectedById({});
      setPage(1);
      setVideoCursor(null);
      setVideoNextCursor(null);
      setVideoCursorSupported(null);
      setReloadNonce((n) => n + 1);
    },
    [authHeader, bulkBusy, router, selectedVideoIds, setBusy],
  );

  const publishAllInGroup = useCallback(
    async (groupId: string) => {
      if (!authHeader) return;
      if (groupBusyById[groupId]) return;
      setGroupsError(null);
      setError(null);
      setNotice(null);

      setGroupBusyById((prev) => ({ ...prev, [groupId]: true }));
      try {
        const res = await fetch(apiPath(`/v1/admin/groups/${encodeURIComponent(groupId)}/publish-all`), {
          method: "POST",
          headers: { accept: "application/json", Authorization: authHeader },
        });
        if (res.status === 404) {
          setGroupsError("Publish-all-in-group isn’t available yet.");
          return;
        }
        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref("/admin"));
          return;
        }
        if (res.status === 403) {
          setForbidden(true);
          return;
        }
        if (!res.ok) throw new Error(`Publish-all failed: ${res.status}`);
        const data = (await res.json()) as unknown;
        const summary = formatNumericSummary(data);
        setNotice(summary ? `Publish-all complete (${summary}).` : "Publish-all complete.");
        setPage(1);
        setGroupsCursor(null);
        setGroupsNextCursor(null);
        setGroupsCursorSupported(null);
        setReloadNonce((n) => n + 1);
      } catch (e) {
        setError((e as Error).message || "Publish-all failed");
      } finally {
        setGroupBusyById((prev) => ({ ...prev, [groupId]: false }));
      }
    },
    [authHeader, groupBusyById, router],
  );

  const runGroupModerationAction = useCallback(
    async (groupId: string, action: "hide" | "unhide") => {
      if (!authHeader) return;
      if (groupBusyById[groupId]) return;
      setGroupsError(null);
      setError(null);
      setNotice(null);

      setGroupBusyById((prev) => ({ ...prev, [groupId]: true }));
      try {
        const endpoint = `/v1/admin/groups/${encodeURIComponent(groupId)}/${action}`;
        const reason =
          action === "hide" ? (prompt("Hide reason (optional):") ?? "").trim() : "";

        const res = await fetch(apiPath(endpoint), {
          method: "POST",
          headers: {
            accept: "application/json",
            ...(action === "hide" && reason ? { "content-type": "application/json" } : {}),
            Authorization: authHeader,
          },
          ...(action === "hide" && reason ? { body: JSON.stringify({ reason }) } : {}),
        });

        if (res.status === 404) {
          setGroupsError("Moderation endpoints for groups aren’t available yet.");
          return;
        }
        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref("/admin"));
          return;
        }
        if (res.status === 403) {
          setForbidden(true);
          return;
        }
        if (!res.ok) throw new Error(`${action} failed: ${res.status}`);

        setGroupItems((prev) =>
          prev.map((g) =>
            g.groupId === groupId
              ? { ...g, hiddenAt: action === "hide" ? new Date().toISOString() : null }
              : g,
          ),
        );
        setNotice(action === "hide" ? "Group hidden." : "Group unhidden.");
      } catch (e) {
        setError((e as Error).message || "Moderation failed");
      } finally {
        setGroupBusyById((prev) => ({ ...prev, [groupId]: false }));
      }
    },
    [authHeader, groupBusyById, router],
  );

  const runVideoAction = useCallback(
    async (videoId: string, action: "publish" | "unpublish" | "delete") => {
      if (!authHeader) return;
      if (busyById[videoId]) return;

      setBusy(videoId, true);
      setError(null);
      setNotice(null);

      try {
        if (action === "publish") {
          const res = await fetch(apiPath(`/v1/videos/${encodeURIComponent(videoId)}/publish`), {
            method: "POST",
            headers: { accept: "application/json", Authorization: authHeader },
          });
          if (res.status === 401) {
            clearStoredAuthToken();
            router.replace(loginHref("/admin"));
            return;
          }
          if (res.status === 403) {
            setForbidden(true);
            return;
          }
          if (!res.ok) throw new Error(`Publish failed: ${res.status}`);
          setNotice("Published.");
        }

        if (action === "unpublish") {
          const res = await fetch(apiPath(`/v1/admin/videos/${encodeURIComponent(videoId)}/unpublish`), {
            method: "POST",
            headers: { accept: "application/json", Authorization: authHeader },
          });
          if (res.status === 401) {
            clearStoredAuthToken();
            router.replace(loginHref("/admin"));
            return;
          }
          if (res.status === 403) {
            setForbidden(true);
            return;
          }
          if (!res.ok) throw new Error(`Unpublish failed: ${res.status}`);
          setNotice("Unpublished.");
        }

        if (action === "delete") {
          const res = await fetch(apiPath(`/v1/admin/videos/${encodeURIComponent(videoId)}`), {
            method: "DELETE",
            headers: { accept: "application/json", Authorization: authHeader },
          });
          if (res.status === 401) {
            clearStoredAuthToken();
            router.replace(loginHref("/admin"));
            return;
          }
          if (res.status === 403) {
            setForbidden(true);
            return;
          }
          if (res.status !== 204) throw new Error(`Delete failed: ${res.status}`);
          setNotice("Deleted.");
        }

	        setPage(1);
	        setVideoCursor(null);
	        setVideoNextCursor(null);
	        setVideoCursorSupported(null);
	        setReloadNonce((n) => n + 1);
	      } catch (e) {
	        setError((e as Error).message || "Action failed");
	      } finally {
        setBusy(videoId, false);
      }
    },
    [authHeader, busyById, router, setBusy],
  );

  const runVideoModerationAction = useCallback(
    async (videoId: string, action: "hide" | "unhide") => {
      if (!authHeader) return;
      if (busyById[videoId]) return;

      setBusy(videoId, true);
      setError(null);
      setNotice(null);

      try {
        const endpoint = `/v1/admin/videos/${encodeURIComponent(videoId)}/${action}`;
        const reason =
          action === "hide" ? (prompt("Hide reason (optional):") ?? "").trim() : "";

        const res = await fetch(apiPath(endpoint), {
          method: "POST",
          headers: {
            accept: "application/json",
            ...(action === "hide" && reason ? { "content-type": "application/json" } : {}),
            Authorization: authHeader,
          },
          ...(action === "hide" && reason ? { body: JSON.stringify({ reason }) } : {}),
        });

        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref("/admin"));
          return;
        }
        if (res.status === 403) {
          setForbidden(true);
          return;
        }
        if (!res.ok) throw new Error(`${action} failed: ${res.status}`);

        setHiddenByVideoId((prev) => ({
          ...prev,
          [videoId]: action === "hide",
        }));
        setNotice(action === "hide" ? "Hidden." : "Unhidden.");
      } catch (e) {
        setError((e as Error).message || "Moderation action failed");
      } finally {
        setBusy(videoId, false);
      }
    },
    [authHeader, busyById, router, setBusy],
  );

  const runPublishRequestAction = useCallback(
    async (videoId: string, action: "approve" | "reject") => {
      if (!authHeader) return;
      if (busyById[videoId]) return;

      setBusy(videoId, true);
      setError(null);
      setNotice(null);

      try {
        const endpoint =
          action === "approve"
            ? `/v1/admin/videos/${encodeURIComponent(videoId)}/approve-publish-request`
            : `/v1/admin/videos/${encodeURIComponent(videoId)}/reject-publish-request`;

        const reason =
          action === "reject" ? (prompt("Reject reason (optional):") ?? "").trim() : "";

        const res = await fetch(apiPath(endpoint), {
          method: "POST",
          headers: {
            accept: "application/json",
            ...(action === "reject" ? { "content-type": "application/json" } : {}),
            Authorization: authHeader,
          },
          ...(action === "reject" ? { body: JSON.stringify(reason ? { reason } : {}) } : {}),
        });

        if (res.status === 404) {
          setNotice("Publish-request review isn’t available yet.");
          return;
        }

        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref("/admin"));
          return;
        }

        if (res.status === 403) {
          setForbidden(true);
          return;
        }

        if (!res.ok) throw new Error(`Request action failed: ${res.status}`);

        setNotice(action === "approve" ? "Request approved." : "Request rejected.");
        setPage(1);
        setVideoCursor(null);
        setVideoNextCursor(null);
        setVideoCursorSupported(null);
        setReloadNonce((n) => n + 1);
      } catch (e) {
        setError((e as Error).message || "Request action failed");
      } finally {
        setBusy(videoId, false);
      }
    },
    [authHeader, busyById, router, setBusy],
  );

  const loadInviteCodes = useCallback(async () => {
    if (!authHeader || inviteLoading) return;
    setInviteLoading(true);
    setError(null);
    try {
      const res = await fetch(apiPath("/v1/admin/invite-codes"), {
        headers: { accept: "application/json", Authorization: authHeader },
      });
      if (res.status === 401) {
        clearStoredAuthToken();
        router.replace(loginHref("/admin"));
        return;
      }
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) throw new Error(`Invite-codes list failed: ${res.status}`);
      const data = (await res.json()) as unknown;
      const items =
        data && typeof data === "object" && "items" in data
          ? ((data as { items?: unknown }).items as unknown)
          : [];
      setInviteCodes(Array.isArray(items) ? (items as InviteCodeItem[]) : []);
    } catch (e) {
      setError((e as Error).message || "Failed to load invite codes");
    } finally {
      setInviteLoading(false);
    }
  }, [authHeader, inviteLoading, router]);

  const createInviteCode = useCallback(async () => {
    if (!authHeader || inviteCreateBusy) return;
    setInviteCreateBusy(true);
    setError(null);
    setLastCreatedInviteCode(null);

    try {
      const expiresAtValue = inviteExpiresAt.trim();
      const body: Record<string, unknown> = { maxUses: Math.max(1, inviteMaxUses) };
      if (expiresAtValue) body.expiresAt = expiresAtValue;

      const res = await fetch(apiPath("/v1/admin/invite-codes"), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify(body),
      });
      if (res.status === 401) {
        clearStoredAuthToken();
        router.replace(loginHref("/admin"));
        return;
      }
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) throw new Error(`Invite-code create failed: ${res.status}`);

      const json = (await res.json()) as unknown;
      const inviteCode =
        json && typeof json === "object" && "inviteCode" in json
          ? String((json as { inviteCode?: unknown }).inviteCode ?? "")
          : "";
      if (inviteCode.trim()) setLastCreatedInviteCode(inviteCode);
      setNotice("Invite code created.");
      await loadInviteCodes();
    } catch (e) {
      setError((e as Error).message || "Invite-code create failed");
    } finally {
      setInviteCreateBusy(false);
    }
  }, [authHeader, inviteCreateBusy, inviteExpiresAt, inviteMaxUses, loadInviteCodes, router]);

  const revokeInviteCode = useCallback(
    async (id: string) => {
      if (!authHeader) return;
      setError(null);
      try {
        const res = await fetch(apiPath(`/v1/admin/invite-codes/${encodeURIComponent(id)}/revoke`), {
          method: "POST",
          headers: { accept: "application/json", Authorization: authHeader },
        });
        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref("/admin"));
          return;
        }
        if (res.status === 403) {
          setForbidden(true);
          return;
        }
        if (!res.ok) throw new Error(`Revoke failed: ${res.status}`);
        setNotice("Invite code revoked.");
        await loadInviteCodes();
      } catch (e) {
        setError((e as Error).message || "Revoke failed");
      }
    },
    [authHeader, loadInviteCodes, router],
  );

  const loadUsers = useCallback(async () => {
    if (!authHeader || usersLoading) return;
    setUsersLoading(true);
    setError(null);

    try {
      const res = await fetch(apiPath("/v1/admin/users"), {
        headers: { accept: "application/json", Authorization: authHeader },
      });
      if (res.status === 401) {
        clearStoredAuthToken();
        router.replace(loginHref("/admin"));
        return;
      }
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) throw new Error(`Users list failed: ${res.status}`);
      const data = (await res.json()) as unknown;
      const items =
        data && typeof data === "object" && "items" in data
          ? ((data as { items?: unknown }).items as unknown)
          : [];
      setAdminUsers(Array.isArray(items) ? (items as AdminUserItem[]) : []);
    } catch (e) {
      setError((e as Error).message || "Failed to load users");
    } finally {
      setUsersLoading(false);
    }
  }, [authHeader, router, usersLoading]);

  const setAdminForUser = useCallback(
    async (userId: string, nextAdmin: boolean) => {
      if (!authHeader) return;
      setError(null);

      try {
        const path = nextAdmin
          ? `/v1/admin/users/${encodeURIComponent(userId)}/grant-admin`
          : `/v1/admin/users/${encodeURIComponent(userId)}/revoke-admin`;
        const res = await fetch(apiPath(path), {
          method: "POST",
          headers: { accept: "application/json", Authorization: authHeader },
        });
        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref("/admin"));
          return;
        }
        if (res.status === 403) {
          setForbidden(true);
          return;
        }
        if (!res.ok) throw new Error(`Admin update failed: ${res.status}`);
        setNotice(nextAdmin ? "Granted admin." : "Revoked admin.");
        await loadUsers();
      } catch (e) {
        setError((e as Error).message || "Admin update failed");
      }
    },
    [authHeader, loadUsers, router],
  );

  const list = useMemo(() => {
    if (forbidden) {
      return (
        <div className={cx(ui.banner.base, ui.banner.error, "p-6")}>
          <div className="text-sm font-medium">Forbidden</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Your account is logged in, but does not have admin privileges.
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/profile"
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Open Profile
            </Link>
            <Link
              href="/"
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Browse
            </Link>
          </div>
        </div>
      );
    }

    if (mode === "groups") {
      if (groupsLoading) {
        return (
          <div className="space-y-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className={cx("h-20", ui.skeleton)}
              />
            ))}
          </div>
        );
      }

      if (groupsError) {
        return (
          <ErrorState
            title="Admin groups error"
            message={groupsError}
            actions={
              <>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                >
                  Retry
                </button>
                <Link
                  href="/profile"
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                >
                  Profile
                </Link>
              </>
            }
          />
        );
      }

      if (groupItems.length === 0) {
        return (
          <EmptyState
            title="No groups"
            description="Try adjusting filters, or create a group in your account."
            actions={
              <>
                <Link
                  href="/groups"
                  className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                >
                  Open My Groups
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setOwnerEmail("");
                  }}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                >
                  Clear filters
                </button>
              </>
            }
          />
        );
      }

      const canLoadMore = groupsCursorSupported
        ? Boolean(groupsNextCursor)
        : groupItems.length === limit && limit < MAX_LIMIT;

      return (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-border bg-surface">
            <div className="grid grid-cols-12 gap-2 border-b border-border bg-surface-2 px-4 py-2 text-xs text-muted-foreground">
              <div className="col-span-5">Group</div>
              <div className="col-span-3">Owner</div>
              <div className="col-span-2">Published</div>
              <div className="col-span-2 text-right">Actions</div>
            </div>
            <div className="divide-y divide-border">
              {groupItems.map((g) => {
                const busy = Boolean(groupBusyById[g.groupId]);
                const hidden = Boolean(g.hiddenAt);
                const visibilityLabel =
                  g.visibility === "public"
                    ? "Public"
                    : g.visibility === "unlisted"
                      ? "Unlisted"
                      : g.visibility === "private"
                        ? "Private"
                        : null;
                const publishedCount =
                  typeof g.publishedCount === "number"
                    ? g.publishedCount
                    : typeof g.videoCount === "number"
                      ? g.videoCount
                      : null;
                return (
                  <div key={g.groupId} className="grid grid-cols-12 gap-2 px-4 py-3 text-sm">
                    <div className="col-span-5 min-w-0">
                      <Link
                        href={`/playlists/${encodeURIComponent(g.groupId)}`}
                        className="block truncate font-medium text-foreground hover:underline"
                      >
                        {g.name}
                      </Link>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {visibilityLabel ? (
                          <span className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                            {visibilityLabel}
                          </span>
                        ) : null}
                        {hidden ? (
                          <span className="rounded-full border border-orange-500/40 bg-orange-500/10 px-2 py-0.5 text-[10px] font-semibold text-foreground">
                            Hidden
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 truncate font-mono text-xs text-muted-foreground">
                        {g.groupId}
                      </div>
                    </div>
                    <div className="col-span-3 truncate text-xs text-muted-foreground">
                      {g.ownerEmail ?? "—"}
                    </div>
                    <div className="col-span-2 text-xs text-muted-foreground">
                      {publishedCount !== null ? String(publishedCount) : "—"}
                    </div>
                    <div className="col-span-2 flex justify-end">
                      <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => publishAllInGroup(g.groupId)}
                        className="rounded-lg bg-accent px-2 py-1 text-xs font-medium text-accent-foreground transition enabled:hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {busy ? "Publishing…" : "Publish all"}
                      </button>
                      <button
                        type="button"
                        disabled={busy || hidden}
                        onClick={() => void runGroupModerationAction(g.groupId, "hide")}
                        className="rounded-lg border border-border bg-surface px-2 py-1 text-xs font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                        title="Hides the group from public pages (returns 404)"
                      >
                        Hide
                      </button>
                      <button
                        type="button"
                        disabled={busy || !hidden}
                        onClick={() => void runGroupModerationAction(g.groupId, "unhide")}
                        className="rounded-lg border border-border bg-surface px-2 py-1 text-xs font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                        title="Restores a hidden group"
                      >
                        Unhide
                      </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {canLoadMore ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  if (groupsCursorSupported) {
                    if (groupsNextCursor) setGroupsCursor(groupsNextCursor);
                  } else {
                    setPage((p) => p + 1);
                  }
                }}
                disabled={groupsLoadingMore}
                className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
              >
                {groupsLoadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          ) : null}
        </div>
      );
    }

    if (loading) {
      return (
        <div className="space-y-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className={cx("h-28", ui.skeleton)}
            />
          ))}
        </div>
      );
    }

    if (error) {
      return (
        <ErrorState
          title="Admin error"
          message={error}
          actions={
            <>
              <button
                type="button"
                onClick={() => location.reload()}
                className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
              >
                Reload
              </button>
              <Link
                href="/profile"
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                Profile
              </Link>
            </>
          }
        />
      );
    }

    if (items.length === 0) {
      return (
        <EmptyState
          title="No videos"
          description="Try clearing filters or uploading a new video."
          actions={
            <>
              <Link
                href="/upload"
                className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
              >
                Upload
              </Link>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setStatus("");
                }}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                Clear filters
              </button>
            </>
          }
        />
      );
    }

    const selectedCount = selectedVideoIds.length;
    const canBulk = selectedCount > 0 && !bulkBusy;
    const canLoadMore = videoCursorSupported
      ? Boolean(videoNextCursor)
      : items.length === limit && limit < MAX_LIMIT;

    return (
      <div className="space-y-4">
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <button
              type="button"
              onClick={toggleSelectAllLoaded}
              className="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {allLoadedSelected ? "Clear selection" : "Select loaded"}
            </button>
            <span className="text-xs text-muted-foreground">
              Selected:{" "}
              <span className="font-semibold text-foreground">{selectedCount}</span>
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
	            <button
	              type="button"
	              disabled={!canBulk}
	              onClick={() => runBulkVideoAction("publish")}
	              className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
	            >
	              {bulkBusy ? "Working…" : "Bulk publish"}
	            </button>
	            <button
	              type="button"
	              disabled={!canBulk}
	              onClick={() => void runBulkModerationAction("hide")}
	              className={cx(ui.button.base, ui.button.destructive, ui.button.xs)}
	            >
	              Bulk hide
	            </button>
	            <button
	              type="button"
	              disabled={!canBulk}
	              onClick={() => void runBulkModerationAction("unhide")}
	              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
	            >
	              Bulk restore
	            </button>
	            <button
	              type="button"
	              disabled={!canBulk}
	              onClick={() => runBulkVideoAction("unpublish")}
	              className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
	            >
	              Bulk unpublish
	            </button>
	            <button
	              type="button"
	              disabled={!canBulk}
	              onClick={() => runBulkVideoAction("delete")}
	              className={cx(ui.button.base, ui.button.destructive, ui.button.xs)}
	            >
	              Bulk delete
	            </button>
          </div>
        </div>

        {items.map((v) => {
          const busy = Boolean(busyById[v.videoId]);
          const canPublish = v.status === "ready";
          const canUnpublish = v.status === "published";
          const canDelete = v.status !== "deleted";
          const selected = Boolean(selectedById[v.videoId]);
          const hidden = Boolean(hiddenByVideoId[v.videoId]);

          const requestStatusRaw = (v.publishRequestStatus ?? "").trim();
          const requestStatus = requestStatusRaw.toLowerCase();
          const showRequestStatus = Boolean(requestStatus && requestStatus !== "none");
          const requestPending =
            showRequestStatus &&
            (requestStatus.includes("pending") || requestStatus.includes("requested"));

          return (
            <div
              key={v.videoId}
              className="overflow-hidden rounded-2xl border border-border bg-surface"
            >
              <div className="flex flex-col sm:flex-row">
                <Link
                  href={`/watch/${encodeURIComponent(v.videoId)}`}
                  className="block sm:w-64"
                >
                  <VideoCover
                    thumbnailUrl={v.thumbnailUrl}
                    status={statusLabel(v.status)}
                    showStatus
                  />
                </Link>

                <div className="flex-1 space-y-3 p-4">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={(e) => toggleSelected(v.videoId, e.target.checked)}
                        disabled={bulkBusy}
                        className="mt-1 h-4 w-4 cursor-pointer accent-foreground disabled:cursor-not-allowed"
                        aria-label={`Select video ${v.title || v.videoId}`}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">{v.title}</div>
                        <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {v.description || "—"}
                        </div>
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      <div>Created: {formatWhen(v.createdAt) ?? "—"}</div>
                      <div>Published: {formatWhen(v.publishedAt) ?? "—"}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
	                    <button
	                      type="button"
	                      disabled={!canPublish || busy}
	                      onClick={() => runVideoAction(v.videoId, "publish")}
	                      className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
	                    >
	                      Publish
	                    </button>
	                    <button
	                      type="button"
	                      disabled={!canUnpublish || busy}
	                      onClick={() => runVideoAction(v.videoId, "unpublish")}
	                      className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
	                    >
	                      Unpublish
	                    </button>
                      <button
                        type="button"
                        disabled={busy || hidden}
                        onClick={() => runVideoModerationAction(v.videoId, "hide")}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                        title="Hides the video from public pages (returns 404)"
                      >
                        Hide
                      </button>
                      <button
                        type="button"
                        disabled={busy || !hidden}
                        onClick={() => runVideoModerationAction(v.videoId, "unhide")}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                        title="Restores a hidden video"
                      >
                        Unhide
                      </button>
	                    <button
	                      type="button"
	                      disabled={!canDelete || busy}
	                      onClick={() => runVideoAction(v.videoId, "delete")}
	                      className={cx(ui.button.base, ui.button.destructive, ui.button.xs)}
	                    >
	                      Delete
	                    </button>

                      {requestPending ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => runPublishRequestAction(v.videoId, "approve")}
                            className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
                            title="Approve creator publish/unpublish request"
                          >
                            Approve request
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => runPublishRequestAction(v.videoId, "reject")}
                            className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                            title="Reject creator publish/unpublish request"
                          >
                            Reject
                          </button>
                        </>
                      ) : null}

                    <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                      {hidden ? (
                        <span className="rounded-full border border-orange-500/40 bg-orange-500/10 px-2 py-1 text-[10px] font-semibold text-foreground">
                          Hidden
                        </span>
                      ) : null}
                      <span className="rounded-full border border-border bg-surface-2 px-2 py-1">
                        {statusLabel(v.status)}
                      </span>
                      {showRequestStatus ? (
                        <span className="rounded-full border border-accent/40 bg-accent/10 px-2 py-1 text-[10px] font-semibold text-foreground">
                          Request: {requestStatusRaw}
                        </span>
                      ) : null}
                      <span className="font-mono">{v.videoId}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {canLoadMore ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                if (videoCursorSupported) {
                  if (videoNextCursor) setVideoCursor(videoNextCursor);
                } else {
                  setPage((p) => p + 1);
                }
              }}
              disabled={loadingMore}
              className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          </div>
        ) : null}
      </div>
    );
  }, [
    allLoadedSelected,
    bulkBusy,
    busyById,
    hiddenByVideoId,
    error,
    forbidden,
    groupBusyById,
    groupItems,
    groupsCursorSupported,
    groupsError,
    groupsLoading,
    groupsLoadingMore,
    groupsNextCursor,
    items,
    limit,
    loading,
    loadingMore,
    mode,
    publishAllInGroup,
    runGroupModerationAction,
    runBulkModerationAction,
    runBulkVideoAction,
    runVideoAction,
    runVideoModerationAction,
    selectedById,
    selectedVideoIds.length,
    toggleSelectAllLoaded,
    toggleSelected,
    videoCursorSupported,
    videoNextCursor,
    runPublishRequestAction,
  ]);

  const invitePanel = useMemo(() => {
    if (forbidden) return null;
    return (
      <section className="rounded-2xl border border-border bg-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-medium">Invite codes</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Create invite codes for invite-only registration.
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadInviteCodes().catch(() => setError("Failed to load invite codes"))}
            disabled={inviteLoading}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            {inviteLoading ? "Loading…" : inviteCodes ? "Refresh" : "Load"}
          </button>
        </div>

        <div className="mt-4 grid gap-4">
          {lastCreatedInviteCode ? (
            <div className={cx(ui.banner.base, ui.banner.success, "rounded-xl")}>
              New invite code:{" "}
              <span className="font-mono text-foreground">{lastCreatedInviteCode}</span>
              <div className="mt-1 text-xs text-muted-foreground">
                Copy it now; it may not be shown again.
              </div>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-2">
              <span className="text-sm font-medium">Max uses</span>
              <input
                type="number"
                min={1}
                value={inviteMaxUses}
                onChange={(e) => setInviteMaxUses(Number(e.target.value || 1))}
                className={ui.control.base}
                disabled={inviteCreateBusy}
              />
            </label>
            <label className="grid gap-2 sm:col-span-2">
              <span className="text-sm font-medium">Expires at (optional)</span>
              <input
                value={inviteExpiresAt}
                onChange={(e) => setInviteExpiresAt(e.target.value)}
                placeholder="2026-01-31T00:00:00Z"
                className={ui.control.base}
                disabled={inviteCreateBusy}
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => createInviteCode().catch(() => setError("Invite-code create failed"))}
            disabled={inviteCreateBusy}
            className={cx("w-fit", ui.button.base, ui.button.primary, ui.button.sm)}
          >
            {inviteCreateBusy ? "Creating…" : "Create invite code"}
          </button>

          {inviteCodes ? (
            <div className="overflow-hidden rounded-xl border border-border">
              <div className="grid grid-cols-12 gap-2 border-b border-border bg-surface-2 px-4 py-2 text-xs text-muted-foreground">
                <div className="col-span-4">Code prefix</div>
                <div className="col-span-3">Uses</div>
                <div className="col-span-3">Expires</div>
                <div className="col-span-2 text-right">Actions</div>
              </div>
              <div className="divide-y divide-border">
                {inviteCodes.map((c, i) => {
                  const id = c.inviteCodeId ?? c.id ?? String(i);
                  const prefix = c.codePrefix ?? "—";
                  const uses = `${c.usedCount ?? 0}/${c.maxUses ?? "—"}`;
                  const expires = c.expiresAt ? formatWhen(c.expiresAt) ?? c.expiresAt : "—";
                  const revoked = Boolean(c.revokedAt);
                  return (
                    <div key={id} className="grid grid-cols-12 gap-2 px-4 py-3 text-sm">
                      <div className="col-span-4 font-mono text-xs text-muted-foreground">
                        {prefix}
                      </div>
                      <div className="col-span-3 text-xs text-muted-foreground">{uses}</div>
                      <div className="col-span-3 text-xs text-muted-foreground">{expires}</div>
                      <div className="col-span-2 flex justify-end">
                        <button
                          type="button"
                          disabled={revoked}
                          onClick={() => revokeInviteCode(id).catch(() => setError("Revoke failed"))}
                          className="rounded-lg border border-border bg-surface px-2 py-1 text-xs font-medium text-foreground transition enabled:hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {revoked ? "Revoked" : "Revoke"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">Not loaded.</div>
          )}
        </div>
      </section>
    );
  }, [createInviteCode, forbidden, inviteCodes, inviteCreateBusy, inviteExpiresAt, inviteLoading, inviteMaxUses, lastCreatedInviteCode, loadInviteCodes, revokeInviteCode]);

  const usersPanel = useMemo(() => {
    if (forbidden) return null;
    return (
      <section className="rounded-2xl border border-border bg-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-medium">Admin provisioning</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Grant or revoke admin privileges for existing users.
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadUsers().catch(() => setError("Failed to load users"))}
            disabled={usersLoading}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition enabled:hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
          >
            {usersLoading ? "Loading…" : adminUsers ? "Refresh" : "Load"}
          </button>
        </div>

        <div className="mt-4">
          {adminUsers ? (
            <div className="overflow-hidden rounded-xl border border-border">
              <div className="grid grid-cols-12 gap-2 border-b border-border bg-surface-2 px-4 py-2 text-xs text-muted-foreground">
                <div className="col-span-6">Email</div>
                <div className="col-span-3">Role</div>
                <div className="col-span-3 text-right">Actions</div>
              </div>
              <div className="divide-y divide-border">
                {adminUsers.map((u) => {
                  const admin = Boolean(u.isAdmin ?? u.is_admin);
                  return (
                    <div key={u.userId} className="grid grid-cols-12 gap-2 px-4 py-3 text-sm">
                      <div className="col-span-6 truncate text-xs text-muted-foreground">
                        {u.email}
                      </div>
                      <div className="col-span-3 text-xs text-muted-foreground">
                        {admin ? "Admin" : "User"}
                      </div>
                      <div className="col-span-3 flex justify-end gap-2">
                        {admin ? (
                          <button
                            type="button"
                            onClick={() => setAdminForUser(u.userId, false).catch(() => setError("Revoke failed"))}
                            className="rounded-lg border border-border bg-surface px-2 py-1 text-xs font-medium text-foreground transition enabled:hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            Revoke
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setAdminForUser(u.userId, true).catch(() => setError("Grant failed"))}
                            className="rounded-lg bg-accent px-2 py-1 text-xs font-medium text-accent-foreground transition enabled:hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            Grant
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">Not loaded.</div>
          )}
        </div>
      </section>
    );
  }, [adminUsers, forbidden, loadUsers, setAdminForUser, usersLoading]);

  if (!authChecked || !authHeader) {
    return (
      <div className="space-y-6">
        <div className={cx("h-8 w-40", ui.skeleton)} />
        <div className={cx("h-28", ui.skeleton)} />
        <div className={cx("h-28", ui.skeleton)} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Admin access uses normal login + role (no <code className="text-foreground">x-admin-key</code>).
          </p>
        </div>
      <div className="flex gap-2">
          <Link
            href="/profile"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Profile
          </Link>
          <Link
            href="/upload"
            className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
          >
            Upload
          </Link>
        </div>
      </div>

      {notice ? (
        <div className={cx(ui.banner.base, ui.banner.success)}>{notice}</div>
      ) : null}

      <div className="rounded-2xl border border-border bg-surface p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="grid gap-2">
            <span className="text-sm font-medium">Mode</span>
            <div className="inline-flex overflow-hidden rounded-xl border border-border bg-surface-2">
              <button
                type="button"
                onClick={() => setModeAndUrl("videos")}
                className={
                  mode === "videos"
                    ? "px-3 py-2 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    : "px-3 py-2 text-sm text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                }
              >
                Videos
              </button>
              <button
                type="button"
                onClick={() => setModeAndUrl("groups")}
                className={
                  mode === "groups"
                    ? "border-l border-border px-3 py-2 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    : "border-l border-border px-3 py-2 text-sm text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                }
              >
                Groups
              </button>
            </div>
          </div>

          <label className="grid gap-2">
            <span className="text-sm font-medium">Per page</span>
	            <select
	              value={pageSize}
	              onChange={(e) =>
	                setPageSize(Number(e.target.value) as (typeof PAGE_SIZE_OPTIONS)[number])
	              }
	              className={ui.control.base}
	            >
              {PAGE_SIZE_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <label className="grid gap-2 sm:col-span-2">
            <span className="text-sm font-medium">
              {mode === "groups" ? "Search groups" : "Search videos"}
            </span>
	            <input
	              value={query}
	              onChange={(e) => setQuery(e.target.value)}
	              placeholder={
	                mode === "groups" ? "Search name…" : "Search title/description…"
	              }
	              className={ui.control.base}
	            />
          </label>

          {mode === "groups" ? (
            <label className="grid gap-2 sm:col-span-2">
              <span className="text-sm font-medium">Owner email</span>
	              <input
	                value={ownerEmail}
	                onChange={(e) => setOwnerEmail(e.target.value)}
	                placeholder="user@example.com"
	                className={ui.control.base}
	              />
            </label>
          ) : (
            <>
              <label className="grid gap-2">
                <span className="text-sm font-medium">Status</span>
	              <select
	                value={status}
	                onChange={(e) => setStatus(e.target.value as StatusFilter)}
	                className={ui.control.base}
	              >
                  <option value="">All active</option>
                  <option value="all">All (incl. deleted)</option>
                  <option value="uploading">Uploading</option>
                  <option value="ready">Ready (Unlisted)</option>
                  <option value="published">Published</option>
                  <option value="failed">Failed</option>
                  <option value="deleted">Deleted</option>
                </select>
              </label>

              <label className="grid gap-2">
                <span className="text-sm font-medium">Moderation</span>
                <select
                  value={moderation}
                  onChange={(e) => setModeration(e.target.value as ModerationFilter)}
                  className={ui.control.base}
                >
                  <option value="all">All</option>
                  <option value="hidden">Hidden only</option>
                </select>
              </label>
            </>
          )}
        </div>
      </div>

      {list}
      {invitePanel}
      {usersPanel}
    </div>
  );
}
