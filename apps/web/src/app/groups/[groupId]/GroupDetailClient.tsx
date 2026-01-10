"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import VideoCard from "@/app/_components/VideoCard";
import VideoCover from "@/app/_components/VideoCover";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem, type GroupVisibility } from "@/lib/groupModels";
import { useHybridList } from "@/lib/hybridList";
import {
  bearerToken,
  clearStoredAuthToken,
  getStoredAuthToken,
} from "@/lib/uploadAuth";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

function safeVideoItems(data: unknown): VideoListItem[] {
  return extractVideoItems(data).map((v) => ({
    videoId: v.videoId,
    title: typeof v.title === "string" && v.title.trim() ? v.title : v.videoId,
    description: typeof v.description === "string" ? v.description : "",
    status: typeof v.status === "string" ? v.status : "",
    publishedAt: v.publishedAt ?? null,
    createdAt: v.createdAt ?? null,
    thumbnailUrl: v.thumbnailUrl ?? null,
  }));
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

function reorderList(ids: string[], fromId: string, toId: string): string[] {
  if (fromId === toId) return ids;
  const fromIdx = ids.indexOf(fromId);
  const toIdx = ids.indexOf(toId);
  if (fromIdx < 0 || toIdx < 0) return ids;
  const next = ids.slice();
  next.splice(fromIdx, 1);
  next.splice(toIdx, 0, fromId);
  return next;
}

function orderedVideos(items: VideoListItem[], orderIds: string[]): VideoListItem[] {
  if (orderIds.length === 0) return items;
  const byId = new Map(items.map((it) => [it.videoId, it] as const));
  const next: VideoListItem[] = [];
  const seen = new Set<string>();
  for (const id of orderIds) {
    const item = byId.get(id);
    if (!item) continue;
    next.push(item);
    seen.add(id);
  }
  for (const item of items) {
    if (seen.has(item.videoId)) continue;
    next.push(item);
  }
  return next;
}

export default function GroupDetailClient({ groupId }: { groupId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const groupPath = `/groups/${encodeURIComponent(groupId)}`;
  const groupWatchBase = `/watch`;

  const [token, setToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  useEffect(() => {
    setToken(getStoredAuthToken());
    setAuthChecked(true);
  }, []);

  useEffect(() => {
    if (!authChecked) return;
    if (token) return;
    router.replace(`/playlists/${encodeURIComponent(groupId)}`);
  }, [authChecked, groupId, router, token]);

  const [groupName, setGroupName] = useState<string | null>(null);
  const [ownerGroup, setOwnerGroup] = useState<GroupListItem | null>(null);
  const [visibility, setVisibility] = useState<GroupVisibility | null>(null);
  const [visibilityBusy, setVisibilityBusy] = useState(false);

  const [addValue, setAddValue] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [removeBusyId, setRemoveBusyId] = useState<string | null>(null);
  const [copyBusyId, setCopyBusyId] = useState<string | null>(null);

  const [renameValue, setRenameValue] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);

  const [descriptionValue, setDescriptionValue] = useState("");
  const [descriptionBusy, setDescriptionBusy] = useState(false);

  const [deleteArmed, setDeleteArmed] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [duplicateBusy, setDuplicateBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);

  const [ownerOrderIds, setOwnerOrderIds] = useState<string[]>([]);
  const [orderTouched, setOrderTouched] = useState(false);
  const [orderBusy, setOrderBusy] = useState(false);
  const [draggingVideoId, setDraggingVideoId] = useState<string | null>(null);

  const [coverVideoId, setCoverVideoId] = useState<string | null>(null);
  const [coverThumbnailOverride, setCoverThumbnailOverride] = useState<string | null>(
    null,
  );
  const [coverBusyId, setCoverBusyId] = useState<string | null>(null);

  const [selectMode, setSelectMode] = useState(false);
  const [selectedById, setSelectedById] = useState<Record<string, boolean>>({});
  const [bulkRemoveBusy, setBulkRemoveBusy] = useState(false);

  const ownerListHeaders = useMemo(
    () => (authHeader ? { Authorization: authHeader } : undefined),
    [authHeader],
  );

  const onOwnerUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref(groupPath));
  }, [groupPath, router]);

  const publicVideos = useHybridList<VideoListItem>({
    enabled: visibility !== "private",
    key: `group-public:${groupId}:${visibility ?? "unknown"}`,
    endpoint: `/v1/groups/${encodeURIComponent(groupId)}`,
    baseQuery: "",
    pageSize: 24,
    maxLimit: 100,
    notFoundMessage: "Group not found (or has no published videos).",
    extractItems: safeVideoItems,
    onData: (data) => {
      if (!data || typeof data !== "object") return;
      const raw = data as Record<string, unknown>;
      if (typeof raw.name === "string" && raw.name.trim()) {
        setGroupName(raw.name.trim());
      }
    },
  });

  useEffect(() => {
    if (!authHeader) return;
    const ac = new AbortController();
    (async () => {
      try {
        const res = await fetch(apiPath("/v1/me/groups?limit=100"), {
          signal: ac.signal,
          headers: { accept: "application/json", Authorization: authHeader },
        });
        if (res.status === 401) {
          clearStoredAuthToken();
          setToken(null);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as unknown;
        const mine = extractGroupItems(data).find((g) => g.groupId === groupId) ?? null;
        setOwnerGroup(mine);
        if (mine?.name) {
          setGroupName(mine.name);
          setRenameValue((prev) => (prev ? prev : mine.name));
        }
        if (typeof mine?.description === "string") {
          setDescriptionValue((prev) => (prev ? prev : mine.description ?? ""));
        }
        if (mine?.visibility === "private" || mine?.visibility === "unlisted" || mine?.visibility === "public") {
          setVisibility(mine.visibility);
        } else {
          setVisibility(null);
        }
      } catch {
        // ignore
      }
    })();
    return () => ac.abort();
  }, [authHeader, groupId]);

  useEffect(() => {
    if (!renameValue.trim() && groupName) {
      setRenameValue(groupName);
    }
  }, [groupName, renameValue]);

  useEffect(() => {
    if (descriptionValue.trim()) return;
    const mine = ownerGroup?.description;
    if (typeof mine === "string" && mine.trim()) {
      setDescriptionValue(mine);
    }
  }, [descriptionValue, ownerGroup?.description]);

  const ownerVideos = useHybridList<VideoListItem>({
    enabled: Boolean(authHeader && ownerGroup),
    key: `group-owner:${groupId}:${reloadNonce}`,
    endpoint: `/v1/me/groups/${encodeURIComponent(groupId)}/videos`,
    baseQuery: "",
    pageSize: 24,
    maxLimit: 100,
    headers: ownerListHeaders,
    onUnauthorized: onOwnerUnauthorized,
    extractItems: safeVideoItems,
  });

  const ownerBaselineIds = useMemo(
    () => ownerVideos.items.map((v) => v.videoId),
    [ownerVideos.items],
  );

  useEffect(() => {
    if (orderTouched) return;
    setOwnerOrderIds(ownerBaselineIds);
  }, [orderTouched, ownerBaselineIds]);

  const orderDirty = useMemo(() => {
    if (!orderTouched) return false;
    if (ownerOrderIds.length !== ownerBaselineIds.length) return true;
    for (let i = 0; i < ownerBaselineIds.length; i += 1) {
      if (ownerOrderIds[i] !== ownerBaselineIds[i]) return true;
    }
    return false;
  }, [orderTouched, ownerBaselineIds, ownerOrderIds]);

  const ownerOrderedVideos = useMemo(
    () => orderedVideos(ownerVideos.items, ownerOrderIds),
    [ownerOrderIds, ownerVideos.items],
  );

  const onDuplicate = useCallback(async () => {
    if (!authHeader) return;
    if (duplicateBusy) return;

    setDuplicateBusy(true);
    setError(null);
    setNotice(null);

    try {
      const suggestedName = groupName?.trim() ? `${groupName.trim()} (copy)` : undefined;
      const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}/duplicate`), {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify(suggestedName ? { name: suggestedName } : {}),
      });

      if (res.status === 401 || res.status === 403) {
        onOwnerUnauthorized();
        return;
      }

      if (res.status === 404) {
        toast({
          variant: "info",
          title: "Duplicate not available yet.",
          description: "This server doesn’t support playlist duplication yet.",
        });
        return;
      }

      if (!res.ok) throw new Error(`Duplicate failed: ${res.status}`);

      const data = (await res.json().catch(() => null)) as { groupId?: unknown } | null;
      const nextGroupId = data && typeof data.groupId === "string" ? data.groupId : null;
      if (!nextGroupId) throw new Error("Duplicate failed: missing groupId");

      toast({ variant: "success", title: "Playlist duplicated." });
      router.push(`/groups/${encodeURIComponent(nextGroupId)}`);
      router.refresh();
    } catch (e) {
      const msg = (e as Error).message || "Duplicate failed";
      setError(msg);
      toast({ variant: "error", title: "Duplicate failed.", description: msg });
    } finally {
      setDuplicateBusy(false);
    }
  }, [authHeader, duplicateBusy, groupId, groupName, onOwnerUnauthorized, router, toast]);

  const onExportLinks = useCallback(async () => {
    if (exportBusy) return;
    if (ownerOrderedVideos.length === 0) {
      toast({ variant: "info", title: "Nothing to export." });
      return;
    }
    if (typeof window === "undefined") return;

    setExportBusy(true);
    try {
      const base = window.location.origin;
      const text = ownerOrderedVideos
        .map(
          (v) =>
            `${base}/watch/${encodeURIComponent(v.videoId)}?groupId=${encodeURIComponent(groupId)}`,
        )
        .join("\n");

      await navigator.clipboard.writeText(text);
      toast({
        variant: "success",
        title: "Playlist links copied.",
        description: `${ownerOrderedVideos.length} link${ownerOrderedVideos.length === 1 ? "" : "s"}`,
      });
    } catch {
      toast({
        variant: "error",
        title: "Copy failed.",
        description: "Your browser blocked clipboard access.",
      });
    } finally {
      setExportBusy(false);
    }
  }, [exportBusy, groupId, ownerOrderedVideos, toast]);

  const onMoveVideo = useCallback(
    (videoId: string, direction: -1 | 1) => {
      setOwnerOrderIds((prev) => {
        const idx = prev.indexOf(videoId);
        if (idx < 0) return prev;
        const nextIdx = idx + direction;
        if (nextIdx < 0 || nextIdx >= prev.length) return prev;
        const next = prev.slice();
        const swap = next[nextIdx];
        next[nextIdx] = videoId;
        next[idx] = swap;
        return next;
      });
      setOrderTouched(true);
    },
    [],
  );

  const onSaveOrder = useCallback(async () => {
    if (!authHeader) return;
    if (orderBusy) return;
    if (!orderDirty) return;

    setOrderBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(
        apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}/videos/order`),
        {
          method: "PATCH",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ orderedVideoIds: ownerOrderIds }),
        },
      );

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref(groupPath));
        return;
      }

      if (res.status === 404) {
        toast({
          variant: "info",
          title: "Reordering not available yet.",
          description: "This server doesn’t support saved group ordering yet.",
        });
        return;
      }

      if (!res.ok) throw new Error(`Save order failed: ${res.status}`);

      toast({ variant: "success", title: "Order saved." });
      setOrderTouched(false);
      setReloadNonce((n) => n + 1);
    } catch (e) {
      toast({
        variant: "error",
        title: "Save failed.",
        description: (e as Error).message || "Failed to save order",
      });
    } finally {
      setOrderBusy(false);
    }
  }, [
    authHeader,
    groupId,
    groupPath,
    orderBusy,
    orderDirty,
    ownerOrderIds,
    router,
    toast,
  ]);

  const onResetOrder = useCallback(() => {
    setOwnerOrderIds(ownerBaselineIds);
    setOrderTouched(false);
  }, [ownerBaselineIds]);

  const onSetCover = useCallback(
    async (video: VideoListItem) => {
      if (!authHeader) return;
      if (coverBusyId) return;

      setCoverBusyId(video.videoId);
      setError(null);
      setNotice(null);
      try {
        const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}`), {
          method: "PATCH",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ coverVideoId: video.videoId }),
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          router.replace(loginHref(groupPath));
          return;
        }

        if (res.status === 404) {
          toast({
            variant: "info",
            title: "Cover selection not available yet.",
            description: "This server doesn’t support custom group covers yet.",
          });
          return;
        }

        if (!res.ok) throw new Error(`Set cover failed: ${res.status}`);

        setCoverVideoId(video.videoId);
        setCoverThumbnailOverride(video.thumbnailUrl ?? null);
        toast({ variant: "success", title: "Cover updated." });
      } catch (e) {
        toast({
          variant: "error",
          title: "Cover update failed.",
          description: (e as Error).message || "Failed to set cover",
        });
      } finally {
        setCoverBusyId(null);
      }
    },
    [authHeader, coverBusyId, groupId, groupPath, router, toast],
  );

  const onCopyOwnerLink = useCallback(async () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${groupPath}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ variant: "success", title: "Owner link copied.", description: url });
    } catch {
      toast({
        variant: "error",
        title: "Copy failed.",
        description: "Your browser blocked clipboard access. You can copy the link from the address bar.",
      });
    }
  }, [groupPath, toast]);

  const canShare = visibility === "public" || visibility === "unlisted";
  const publicHref = canShare ? `/playlists/${encodeURIComponent(groupId)}` : null;

  const onCopyPublicLink = useCallback(async () => {
    if (!canShare) {
      toast({
        variant: "info",
        title: "This group is private.",
        description: "Set visibility to Unlisted or Public to share.",
      });
      return;
    }
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${publicHref}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ variant: "success", title: "Playlist link copied.", description: url });
    } catch {
      toast({
        variant: "error",
        title: "Copy failed.",
        description: "Your browser blocked clipboard access. You can copy the link from the address bar.",
      });
    }
  }, [canShare, publicHref, toast]);

  const onUpdateVisibility = useCallback(
    async (next: GroupVisibility) => {
      if (!authHeader) return;
      if (visibilityBusy) return;
      if (visibility === next) return;

      setVisibilityBusy(true);
      setError(null);
      setNotice(null);
      try {
        const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}`), {
          method: "PATCH",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ visibility: next }),
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          router.replace(loginHref(groupPath));
          return;
        }

        if (!res.ok) throw new Error(`Visibility update failed: ${res.status}`);

        setVisibility(next);
        setOwnerGroup((prev) => (prev ? { ...prev, visibility: next } : prev));
        toast({ variant: "success", title: "Visibility updated." });
      } catch (e) {
        toast({
          variant: "error",
          title: "Visibility update failed.",
          description: (e as Error).message || "Request failed",
        });
      } finally {
        setVisibilityBusy(false);
      }
    },
    [authHeader, groupId, groupPath, router, toast, visibility, visibilityBusy],
  );

  const playAllVideoId = useMemo(() => {
    const ownerFirst = ownerVideos.items[0]?.videoId ?? null;
    const publicFirst = publicVideos.items[0]?.videoId ?? null;
    return ownerFirst ?? publicFirst;
  }, [ownerVideos.items, publicVideos.items]);

  const playAllHref = useMemo(() => {
    if (!playAllVideoId) return null;
    const params = new URLSearchParams();
    params.set("groupId", groupId);
    return `${groupWatchBase}/${encodeURIComponent(playAllVideoId)}?${params.toString()}`;
  }, [groupId, groupWatchBase, playAllVideoId]);

  const shuffleSeed = useCallback(() => {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return String(buf[0] ?? Date.now());
    }
    return String(Date.now());
  }, []);

  const onShufflePlay = useCallback(() => {
    if (!playAllVideoId) return;
    const params = new URLSearchParams();
    params.set("groupId", groupId);
    params.set("shuffle", "1");
    params.set("seed", shuffleSeed());
    router.push(`${groupWatchBase}/${encodeURIComponent(playAllVideoId)}?${params.toString()}`);
  }, [groupId, groupWatchBase, playAllVideoId, router, shuffleSeed]);

  const onSaveDescription = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref(groupPath));
      return;
    }
    if (descriptionBusy) return;

    const nextDescription = descriptionValue.trim();
    if (nextDescription.length > 2000) {
      toast({ variant: "error", title: "Description is too long." });
      return;
    }

    setDescriptionBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}`), {
        method: "PATCH",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ description: nextDescription }),
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref(groupPath));
        return;
      }

      if (!res.ok) throw new Error(`Save failed: ${res.status}`);

      setOwnerGroup((prev) => (prev ? { ...prev, description: nextDescription } : prev));
      toast({ variant: "success", title: "Description saved." });
    } catch (e) {
      toast({
        variant: "error",
        title: "Save failed.",
        description: (e as Error).message || "Request failed",
      });
    } finally {
      setDescriptionBusy(false);
    }
  }, [authHeader, descriptionBusy, descriptionValue, groupId, groupPath, router, toast]);

  const selectedIds = useMemo(
    () => Object.entries(selectedById).filter(([, v]) => v).map(([k]) => k),
    [selectedById],
  );

  useEffect(() => {
    if (!selectMode) return;
    const allowed = new Set(ownerBaselineIds);
    setSelectedById((prev) => {
      const next: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!v) continue;
        if (!allowed.has(k)) continue;
        next[k] = true;
      }
      return next;
    });
  }, [ownerBaselineIds, selectMode]);

  useEffect(() => {
    if (selectMode) return;
    setSelectedById({});
  }, [selectMode]);

  const onCopyVideoLink = useCallback(
    async (videoId: string) => {
      if (typeof window === "undefined") return;
      if (copyBusyId) return;

      const params = new URLSearchParams();
      params.set("groupId", groupId);
      const path = `${groupWatchBase}/${encodeURIComponent(videoId)}?${params.toString()}`;
      const url = `${window.location.origin}${path}`;

      try {
        setCopyBusyId(videoId);
        await navigator.clipboard.writeText(url);
        toast({ variant: "success", title: "Link copied.", description: url });
      } catch {
        toast({
          variant: "error",
          title: "Copy failed.",
          description: "Your browser blocked clipboard access. You can copy the link from the address bar.",
        });
      } finally {
        setCopyBusyId(null);
      }
    },
    [copyBusyId, groupId, groupWatchBase, toast],
  );

  const onAdd = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!authHeader) {
        router.push(loginHref(groupPath));
        return;
      }

      const videoId = parseVideoId(addValue);
      if (!videoId) {
        setError("Paste a watch URL or a videoId.");
        return;
      }

      setAddBusy(true);
      setError(null);
      setNotice(null);
      try {
        const res = await fetch(
          apiPath(
            `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(videoId)}`,
          ),
          {
            method: "PUT",
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );
        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref(groupPath));
          return;
        }
        if (!res.ok) throw new Error(`Add failed: ${res.status}`);
        setAddValue("");
        setNotice("Added.");
        setReloadNonce((n) => n + 1);
      } catch (e2) {
        setError((e2 as Error).message || "Failed to add");
      } finally {
        setAddBusy(false);
      }
    },
    [addValue, authHeader, groupId, groupPath, router],
  );

  const onRemove = useCallback(
    async (videoId: string) => {
      if (!authHeader) {
        router.push(loginHref(groupPath));
        return;
      }
      if (removeBusyId) return;
      setError(null);
      setNotice(null);
      setRemoveBusyId(videoId);
      try {
        const res = await fetch(
          apiPath(
            `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(videoId)}`,
          ),
          {
            method: "DELETE",
            headers: { accept: "application/json", Authorization: authHeader },
          },
        );
        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref(groupPath));
          return;
        }
        if (!res.ok) throw new Error(`Remove failed: ${res.status}`);
        setNotice("Removed.");
        setReloadNonce((n) => n + 1);
      } catch (e2) {
        setError((e2 as Error).message || "Failed to remove");
      } finally {
        setRemoveBusyId(null);
      }
    },
    [authHeader, groupId, groupPath, removeBusyId, router],
  );

  const onBulkRemoveSelected = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref(groupPath));
      return;
    }
    if (bulkRemoveBusy) return;
    if (selectedIds.length === 0) return;

    if (!confirm(`Remove ${selectedIds.length} video(s) from this playlist?`)) return;

    setBulkRemoveBusy(true);
    setError(null);
    setNotice(null);

    try {
      const results = await Promise.allSettled(
        selectedIds.map(async (videoId) => {
          const res = await fetch(
            apiPath(
              `/v1/me/groups/${encodeURIComponent(groupId)}/videos/${encodeURIComponent(videoId)}`,
            ),
            {
              method: "DELETE",
              headers: { accept: "application/json", Authorization: authHeader },
            },
          );

          if (res.status === 401 || res.status === 403) {
            throw new Error("UNAUTHORIZED");
          }

          if (!res.ok) throw new Error(`Remove failed: ${res.status}`);
        }),
      );

      const unauthorized = results.some(
        (r) => r.status === "rejected" && (r.reason as Error).message === "UNAUTHORIZED",
      );
      if (unauthorized) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref(groupPath));
        return;
      }

      const failures = results.filter((r) => r.status === "rejected");
      if (failures.length > 0) {
        toast({
          variant: "error",
          title: "Some removals failed.",
          description: `${selectedIds.length - failures.length} removed, ${failures.length} failed.`,
        });
      } else {
        toast({ variant: "success", title: "Removed selected videos." });
      }

      setSelectedById({});
      setOrderTouched(false);
      setReloadNonce((n) => n + 1);
    } finally {
      setBulkRemoveBusy(false);
    }
  }, [authHeader, bulkRemoveBusy, groupId, groupPath, router, selectedIds, toast]);

  const onRename = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!authHeader) {
        router.push(loginHref(groupPath));
        return;
      }

      const nextName = renameValue.trim();
      if (!nextName) {
        setError("Group name is required.");
        toast({ variant: "error", title: "Group name is required." });
        return;
      }
      if (nextName.length > 120) {
        setError("Group name is too long.");
        toast({ variant: "error", title: "Group name is too long." });
        return;
      }

      setRenameBusy(true);
      setError(null);
      setNotice(null);
      setDeleteArmed(false);

      try {
        const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}`), {
          method: "PATCH",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ name: nextName }),
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          router.replace(loginHref(groupPath));
          return;
        }

        if (!res.ok) {
          throw new Error(`Rename failed: ${res.status}`);
        }

        setGroupName(nextName);
        setOwnerGroup((prev) => (prev ? { ...prev, name: nextName } : prev));
        setNotice("Renamed.");
        toast({ variant: "success", title: "Group renamed." });
      } catch (e2) {
        const msg = (e2 as Error).message || "Rename failed";
        setError(msg);
        toast({ variant: "error", title: "Rename failed.", description: msg });
      } finally {
        setRenameBusy(false);
      }
    },
    [authHeader, groupId, groupPath, renameValue, router, toast],
  );

  const onDelete = useCallback(async () => {
    if (!authHeader) {
      router.push(loginHref(groupPath));
      return;
    }

    setDeleteBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(apiPath(`/v1/me/groups/${encodeURIComponent(groupId)}`), {
        method: "DELETE",
        headers: { accept: "application/json", Authorization: authHeader },
      });

      if (res.status === 401 || res.status === 403) {
        clearStoredAuthToken();
        setToken(null);
        router.replace(loginHref(groupPath));
        return;
      }

      if (!res.ok) {
        throw new Error(`Delete failed: ${res.status}`);
      }

      toast({ variant: "success", title: "Group deleted." });
      router.push("/groups");
      router.refresh();
    } catch (e2) {
      const msg = (e2 as Error).message || "Delete failed";
      setError(msg);
      toast({ variant: "error", title: "Delete failed.", description: msg });
      setDeleteBusy(false);
      return;
    } finally {
      setDeleteArmed(false);
      setDeleteBusy(false);
    }
  }, [authHeader, groupId, groupPath, router, toast]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {groupName ?? "Group"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Public playlists show published videos only. Private playlists are visible to you only.
          </p>
        </div>
	        <div className="flex flex-wrap gap-2">
	          <button
	            type="button"
	            onClick={onCopyOwnerLink}
	            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
	          >
	            Copy owner link
	          </button>
	          <button
	            type="button"
	            onClick={onCopyPublicLink}
	            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
	          >
	            Copy public link
	          </button>
            <button
              type="button"
              onClick={() => void onExportLinks()}
              disabled={exportBusy || ownerOrderedVideos.length === 0}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              {exportBusy ? "Copying…" : "Export links"}
            </button>
            <button
              type="button"
              onClick={() => void onDuplicate()}
              disabled={duplicateBusy}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              {duplicateBusy ? "Duplicating…" : "Duplicate"}
            </button>
	          {publicHref ? (
	            <Link
	              href={publicHref}
	              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              View public page
            </Link>
          ) : null}
          {playAllHref ? (
            <Link
              href={playAllHref}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Play all
            </Link>
          ) : null}
          {playAllVideoId ? (
            <button
              type="button"
              onClick={onShufflePlay}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Shuffle play
            </button>
          ) : null}
          <Link
            href="/groups"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Back to My groups
          </Link>
        </div>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
          <div className="text-sm font-medium">Action failed</div>
          <div className="mt-1 text-sm text-muted-foreground">{error}</div>
        </div>
      ) : null}

      {notice ? <div className="text-sm text-muted-foreground">{notice}</div> : null}

      {ownerGroup ? (
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="text-sm font-semibold">Visibility</div>
          <div className="mt-1 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Private</span>: only you.{" "}
            <span className="font-medium text-foreground">Unlisted</span>: link-only.{" "}
            <span className="font-medium text-foreground">Public</span>: discoverable.
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <select
              value={visibility ?? "private"}
              onChange={(e) => void onUpdateVisibility(e.target.value as GroupVisibility)}
              className={cx(ui.control.base, "sm:max-w-xs")}
              disabled={visibilityBusy}
              aria-label="Playlist visibility"
            >
              <option value="private">Private</option>
              <option value="unlisted">Unlisted</option>
              <option value="public">Public</option>
            </select>
            {visibilityBusy ? (
              <div className="text-xs text-muted-foreground">Saving…</div>
            ) : null}
          </div>
          {!canShare ? (
            <div className="mt-3 text-xs text-muted-foreground">
              Private playlists return 404 on `/playlists/:id`.
            </div>
          ) : visibility === "unlisted" ? (
            <div className="mt-3 text-xs text-muted-foreground">
              Unlisted playlists do not appear in Browse groups; share the public link.
            </div>
          ) : null}
        </div>
      ) : null}

      {ownerGroup && canShare ? (
        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="text-sm font-semibold">Share preview</div>
          <div className="mt-1 text-sm text-muted-foreground">
            This is what people see when you share the public playlist link.
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-[220px,1fr]">
            <VideoCover thumbnailUrl={coverThumbnailOverride ?? ownerGroup.coverThumbnailUrl ?? null} />
            <div className="min-w-0 space-y-2">
              <div className="text-base font-semibold">{groupName ?? ownerGroup.name}</div>
              <div className="text-sm text-muted-foreground">
                {(ownerGroup.description ?? "").trim() || "No description yet."}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void onCopyPublicLink()}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                >
                  Copy public link
                </button>
                {publicHref ? (
                  <Link
                    href={publicHref}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                  >
                    View public page
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Published videos</h2>
        {visibility === "private" ? (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">This playlist is private</div>
            <div className="mt-1 text-sm text-muted-foreground">
              Switch visibility to Unlisted or Public to show a public playlist page.
            </div>
          </div>
        ) : publicVideos.loading ? (
          <div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />
        ) : publicVideos.error ? (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">{publicVideos.error}</div>
            <div className="mt-1 text-sm text-muted-foreground">
              If you own this group, log in to manage it.
            </div>
          </div>
        ) : publicVideos.items.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="text-sm font-medium">No published videos</div>
            <div className="mt-1 text-sm text-muted-foreground">
              This group has no published videos yet.
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {publicVideos.items.map((v) => (
                <VideoCard
                  key={v.videoId}
                  video={v}
                  href={`${groupWatchBase}/${encodeURIComponent(v.videoId)}?groupId=${encodeURIComponent(groupId)}`}
                  showStatus={false}
                />
              ))}
            </div>
            {publicVideos.hasMore ? (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={publicVideos.loadMore}
                  disabled={publicVideos.loadingMore}
                  className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {publicVideos.loadingMore ? "Loading…" : "Load more"}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {ownerGroup ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold">Manage (owner)</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Rename/delete your group, and manage which videos are inside.
              </p>
            </div>
            <Link
              href={loginHref(groupPath)}
              className="text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              Switch account
            </Link>
          </div>

          <div className="grid gap-4 rounded-2xl border border-border bg-surface p-5">
            <form onSubmit={onRename} className="flex flex-col gap-2 sm:flex-row">
              <input
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                placeholder="Group name…"
                className={cx(ui.control.base, "sm:min-w-0 sm:flex-1")}
                disabled={renameBusy || deleteBusy}
              />
              <button
                type="submit"
                disabled={renameBusy || deleteBusy || renameValue.trim() === (groupName ?? "").trim()}
                className={cx(ui.button.base, ui.button.primary, ui.button.sm, "shrink-0 whitespace-nowrap")}
              >
                {renameBusy ? "Saving…" : "Save name"}
              </button>
            </form>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm font-medium">Playlist description</div>
                <div className="text-xs text-muted-foreground">
                  {descriptionValue.trim().length}/2000
                </div>
              </div>
              <textarea
                value={descriptionValue}
                onChange={(e) => setDescriptionValue(e.target.value)}
                placeholder="What’s this playlist about? (shown on the public page)"
                className={cx(ui.control.base, "min-h-24")}
                disabled={descriptionBusy || deleteBusy}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void onSaveDescription()}
                  disabled={descriptionBusy || deleteBusy}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                >
                  {descriptionBusy ? "Saving…" : "Save description"}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-muted-foreground">
                Deleting removes this group but does not delete videos.
              </div>
              <div className="flex flex-wrap gap-2">
                {deleteArmed ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setDeleteArmed(false)}
                      disabled={deleteBusy || renameBusy}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDelete()}
                      disabled={deleteBusy || renameBusy}
                      className={cx(ui.button.base, ui.button.destructive, ui.button.sm)}
                    >
                      {deleteBusy ? "Deleting…" : "Confirm delete"}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDeleteArmed(true)}
                    disabled={deleteBusy || renameBusy}
                    className={cx(ui.button.base, ui.button.destructive, ui.button.sm)}
                  >
                    Delete group
                  </button>
                )}
              </div>
            </div>
          </div>

          <form onSubmit={onAdd} className="flex flex-col gap-2 sm:flex-row">
            <input
              value={addValue}
              onChange={(e) => setAddValue(e.target.value)}
              placeholder="Paste /watch/<id> or videoId…"
              className={ui.control.base}
              disabled={addBusy}
            />
            <button
              type="submit"
              disabled={addBusy}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm, "shrink-0")}
            >
              {addBusy ? "Adding…" : "Add"}
            </button>
          </form>

          {ownerVideos.loading ? (
            <div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />
          ) : ownerVideos.error ? (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
              <div className="text-sm font-medium">Couldn’t load group videos</div>
              <div className="mt-1 text-sm text-muted-foreground">
                {ownerVideos.error}
              </div>
            </div>
          ) : ownerVideos.items.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-6">
              <div className="text-sm font-medium">This group is empty</div>
              <div className="mt-1 text-sm text-muted-foreground">
                Add a video by ID to start building the group.
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="rounded-2xl border border-border bg-surface p-5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <div className="text-sm font-semibold">Order & cover</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      Drag to reorder, or use the arrow buttons. Set a video as the group cover.
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void onSaveOrder()}
                      disabled={!orderDirty || orderBusy}
                      className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                    >
                      {orderBusy ? "Saving…" : orderDirty ? "Save order" : "Order saved"}
                    </button>
                    <button
                      type="button"
                      onClick={onResetOrder}
                      disabled={!orderDirty || orderBusy}
                      className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                    >
                      Reset
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid gap-4 lg:grid-cols-[260px,1fr]">
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">
                      Cover preview
                    </div>
                    <VideoCover
                      thumbnailUrl={
                        coverThumbnailOverride ?? ownerGroup.coverThumbnailUrl ?? null
                      }
                    />
                    <div className="text-xs text-muted-foreground">
                      Public cover may fall back if the selected video isn’t published.
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">
                      Reorder list
                    </div>

                    <ul className="space-y-2">
                      {ownerOrderedVideos.map((v, idx) => {
                        const isCover = coverVideoId === v.videoId;
                        const dragging = draggingVideoId === v.videoId;
                        const busy = orderBusy || coverBusyId === v.videoId;

                        return (
                          <li
                            key={v.videoId}
                            draggable={!busy}
                            onDragStart={() => {
                              if (busy) return;
                              setDraggingVideoId(v.videoId);
                            }}
                            onDragEnd={() => setDraggingVideoId(null)}
                            onDragOver={(e) => {
                              if (!draggingVideoId) return;
                              e.preventDefault();
                            }}
                            onDrop={() => {
                              const fromId = draggingVideoId;
                              setDraggingVideoId(null);
                              if (!fromId) return;
                              setOwnerOrderIds((prev) => reorderList(prev, fromId, v.videoId));
                              setOrderTouched(true);
                            }}
                            className={cx(
                              "flex items-center gap-3 rounded-xl border border-border bg-surface-2/40 px-3 py-2",
                              dragging ? "opacity-60" : "",
                            )}
                          >
                            <span
                              className="cursor-grab select-none text-muted-foreground"
                              aria-hidden="true"
                              title="Drag to reorder"
                            >
                              ⋮⋮
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-medium">
                                {v.title || v.videoId}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <span className="font-mono">{v.videoId}</span>
                                {isCover ? (
                                  <span className="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-foreground">
                                    Cover
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onMoveVideo(v.videoId, -1)}
                                disabled={busy || idx === 0}
                                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                                aria-label="Move up"
                                title="Move up"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                onClick={() => onMoveVideo(v.videoId, 1)}
                                disabled={busy || idx === ownerOrderedVideos.length - 1}
                                className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                                aria-label="Move down"
                                title="Move down"
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                onClick={() => void onSetCover(v)}
                                disabled={busy}
                                className={cx(
                                  ui.button.base,
                                  ui.button.secondary,
                                  ui.button.xs,
                                  isCover ? "border-accent/40 bg-accent/10" : "",
                                )}
                              >
                                {coverBusyId === v.videoId
                                  ? "Saving…"
                                  : isCover
                                    ? "Cover"
                                    : "Set cover"}
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-semibold">Playlist videos</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {selectMode ? `${selectedIds.length} selected` : "Click a video to play it in context."}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectMode((v) => !v)}
                    className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                    disabled={bulkRemoveBusy}
                  >
                    {selectMode ? "Done" : "Select"}
                  </button>
                  {selectMode ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedById(
                            ownerOrderedVideos.reduce<Record<string, boolean>>((acc, v) => {
                              acc[v.videoId] = true;
                              return acc;
                            }, {}),
                          )
                        }
                        className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                        disabled={bulkRemoveBusy || ownerOrderedVideos.length === 0}
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedById({})}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                        disabled={bulkRemoveBusy || selectedIds.length === 0}
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => void onBulkRemoveSelected()}
                        className={cx(ui.button.base, ui.button.destructive, ui.button.sm)}
                        disabled={bulkRemoveBusy || selectedIds.length === 0}
                      >
                        {bulkRemoveBusy ? "Removing…" : "Remove selected"}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {ownerOrderedVideos.map((v) => {
                  const checked = Boolean(selectedById[v.videoId]);
                  const watchHref = `${groupWatchBase}/${encodeURIComponent(v.videoId)}?groupId=${encodeURIComponent(groupId)}`;
                  return (
                    <div key={v.videoId} className="space-y-2">
                      <div className="relative">
                        <VideoCard video={v} href={watchHref} showStatus />
                        {selectMode ? (
                          <label
                            className={cx(
                              "absolute left-3 top-3 z-30 inline-flex items-center gap-2 rounded-full border border-border bg-surface px-2 py-1 text-xs",
                              bulkRemoveBusy ? "opacity-70" : "cursor-pointer",
                            )}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={bulkRemoveBusy}
                              className={ui.control.checkbox}
                              onChange={(e) =>
                                setSelectedById((prev) => ({
                                  ...prev,
                                  [v.videoId]: e.target.checked,
                                }))
                              }
                              aria-label={`Select ${v.title || v.videoId}`}
                            />
                            <span className="text-muted-foreground">
                              {checked ? "Selected" : "Select"}
                            </span>
                          </label>
                        ) : null}
                      </div>

                      {!selectMode ? (
                        <div className="flex flex-wrap gap-2">
                          <Link
                            href={watchHref}
                            className={cx(ui.button.base, ui.button.secondary, ui.button.xs, "flex-1")}
                          >
                            Play all from here
                          </Link>
                          <button
                            type="button"
                            onClick={() => void onCopyVideoLink(v.videoId)}
                            disabled={copyBusyId === v.videoId}
                            className={cx(ui.button.base, ui.button.secondary, ui.button.xs, "flex-1")}
                          >
                            {copyBusyId === v.videoId ? "Copying…" : "Copy link"}
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemove(v.videoId)}
                            disabled={removeBusyId === v.videoId}
                            className={cx(ui.button.base, ui.button.destructive, ui.button.xs, "flex-1")}
                          >
                            {removeBusyId === v.videoId ? "Removing…" : "Remove"}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {ownerVideos.hasMore ? (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={ownerVideos.loadMore}
                    disabled={ownerVideos.loadingMore}
                    className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {ownerVideos.loadingMore ? "Loading…" : "Load more"}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : authHeader ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Not your group</div>
          <div className="mt-1 text-sm text-muted-foreground">
            You’re logged in, but you don’t own this group.
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Log in to manage this group</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Owners can add and remove videos.
          </div>
          <div className="mt-5">
            <Link
              href={loginHref(groupPath)}
              className="inline-flex items-center rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Log in
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
