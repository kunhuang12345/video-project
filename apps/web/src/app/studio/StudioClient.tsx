"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import VideoCover from "@/app/_components/VideoCover";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
import { useToast } from "@/app/_components/ui/toast";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { apiPath } from "@/lib/apiBasePath";
import { formatWhen } from "@/lib/formatWhen";
import { useHybridList } from "@/lib/hybridList";
import { formatViewCount, normalizeTag } from "@/lib/p5Discoverability";
import { extractVideoItems, type VideoListItem } from "@/lib/videoModels";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";
import StudioDetailsEditor from "./StudioDetailsEditor";
import StudioTagsEditor from "./StudioTagsEditor";
import StudioStoryboardThumbnailPicker from "./StudioStoryboardThumbnailPicker";
import StudioCaptionsManager from "./StudioCaptionsManager";
import StudioChaptersEditor from "./StudioChaptersEditor";

type StatusFilter = "all" | "uploading" | "ready" | "published";
type StudioSort = "new" | "views" | "likes";
type PublishRequestFilter = "all" | "any" | "publish_requested" | "unpublish_requested" | "rejected";

const PAGE_SIZE = 24;
const MAX_LIMIT = 200;

const STATUS_TABS: ReadonlyArray<{ key: StatusFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "uploading", label: "Uploading" },
  { key: "ready", label: "Ready" },
  { key: "published", label: "Published" },
];

function safeNextPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "/studio";
  if (!trimmed.startsWith("/")) return "/studio";
  if (trimmed.startsWith("//")) return "/studio";
  return trimmed;
}

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", safeNextPath(next));
  return `/login?${params.toString()}`;
}

function toStatusLabel(status: string): string {
  if (status === "published") return "Published";
  if (status === "ready") return "Ready";
  if (status === "uploading") return "Uploading";
  return status ? status : "Unknown";
}

function statusBadgeClass(status: string): string {
  if (status === "published") {
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-200";
  }
  if (status === "ready") return "border-border bg-surface-2 text-muted-foreground";
  if (status === "uploading") return "border-sky-500/30 bg-sky-500/10 text-sky-200";
  return "border-border bg-surface-2 text-muted-foreground";
}

function requestBadgeClass(status: string): string {
  const raw = status.trim().toLowerCase();
  if (!raw) return "border-border bg-surface-2 text-muted-foreground";
  if (raw.includes("reject")) return "border-red-500/30 bg-red-500/10 text-red-200";
  if (raw.includes("unpublish")) return "border-amber-500/30 bg-amber-500/10 text-amber-200";
  if (raw.includes("publish")) return "border-accent/40 bg-accent/10 text-foreground";
  if (raw.includes("approve")) return "border-emerald-500/30 bg-emerald-500/10 text-emerald-200";
  return "border-border bg-surface-2 text-muted-foreground";
}

function toRequestLabel(status: string): string {
  const raw = status.trim().toLowerCase();
  if (!raw) return "Request: —";
  if (raw.includes("reject")) return "Request: rejected";
  if (raw.includes("unpublish")) return "Request: unpublish";
  if (raw.includes("publish")) return "Request: publish";
  if (raw.includes("approve")) return "Request: approved";
  if (raw.includes("pending")) return "Request: pending";
  return `Request: ${raw}`;
}

function buildQueryString(params: Record<string, string | null | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (!v) continue;
    sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // ignore and fall back
  }

  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.focus();
    el.select();
    document.execCommand("copy");
    document.body.removeChild(el);
    return true;
  } catch {
    return false;
  }
}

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

function parseTagDraft(draft: string): { tags: string[]; hadInvalid: boolean } {
  const parts = draft
    .split(",")
    .map((it) => it.trim())
    .filter(Boolean);
  if (parts.length === 0) return { tags: [], hadInvalid: false };

  const out: string[] = [];
  const seen = new Set<string>();
  let hadInvalid = false;

  for (const part of parts) {
    const normalized = normalizeTag(part);
    if (!normalized) {
      hadInvalid = true;
      continue;
    }
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
    if (out.length >= 10) break;
  }

  return { tags: out, hadInvalid };
}

export default function StudioClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const q = (searchParams.get("q") ?? "").trim();
  const statusParam = (searchParams.get("status") ?? "all").toLowerCase();
  const status: StatusFilter =
    statusParam === "uploading" || statusParam === "ready" || statusParam === "published"
      ? statusParam
      : "all";

  const sortParam = (searchParams.get("sort") ?? "new").toLowerCase();
  const sort: StudioSort = sortParam === "views" || sortParam === "likes" ? sortParam : "new";
  const apiSort: Exclude<StudioSort, "likes"> = sort === "likes" ? "new" : sort;

  const requestParam = (searchParams.get("publishRequestStatus") ?? "all").trim().toLowerCase();
  const publishRequestStatus: PublishRequestFilter =
    requestParam === "any" ||
    requestParam === "publish_requested" ||
    requestParam === "unpublish_requested" ||
    requestParam === "rejected"
      ? requestParam
      : "all";

  const [token, setToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const authHeader = useMemo(() => (token ? bearerToken(token) : null), [token]);

  const [reloadNonce, setReloadNonce] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [deletedIds, setDeletedIds] = useState<Record<string, boolean>>({});
  const [busyById, setBusyById] = useState<Record<string, boolean>>({});
  const [publishRequestBusyById, setPublishRequestBusyById] = useState<Record<string, boolean>>(
    {},
  );
  const [publishRequestOverrideById, setPublishRequestOverrideById] = useState<
    Record<string, { status: string; requestedAt: string }>
  >({});
  const [selectedById, setSelectedById] = useState<Record<string, boolean>>({});
  const [bulkBusy, setBulkBusy] = useState(false);
  const [tagsOverrideById, setTagsOverrideById] = useState<Record<string, string[]>>({});
  const [detailsOverrideById, setDetailsOverrideById] = useState<
    Record<string, { title: string; description: string }>
  >({});
  const [thumbnailOverrideById, setThumbnailOverrideById] = useState<Record<string, string | null>>(
    {},
  );
  const [bulkTagsMode, setBulkTagsMode] = useState<"append" | "remove" | "replace">("append");
  const [bulkTagsDraft, setBulkTagsDraft] = useState("");

  useEffect(() => {
    queueMicrotask(() => {
      const stored = getStoredAuthToken();
      if (!stored) {
        setAuthChecked(true);
        return;
      }
      setToken(stored);
      setAuthChecked(true);
    });
  }, []);

  useEffect(() => {
    if (!authChecked) return;
    if (authHeader) return;
    const next = (() => {
      try {
        return `${window.location.pathname}${window.location.search}`;
      } catch {
        return "/studio";
      }
    })();
    router.replace(loginHref(next));
  }, [authChecked, authHeader, router]);

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status !== "all") params.set("status", status);
    if (apiSort !== "new") params.set("sort", apiSort);
    if (publishRequestStatus !== "all") params.set("publishRequestStatus", publishRequestStatus);
    return params.toString();
  }, [apiSort, publishRequestStatus, q, status]);

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    router.replace(loginHref("/studio"));
  }, [router]);

  const requestPublish = useCallback(
    async (videoId: string, action: "publish" | "unpublish") => {
      if (!authHeader) return;
      if (publishRequestBusyById[videoId]) return;

      setPublishRequestBusyById((prev) => ({ ...prev, [videoId]: true }));
      setError(null);

      try {
        const endpoint =
          action === "publish"
            ? `/v1/me/videos/${encodeURIComponent(videoId)}/request-publish`
            : `/v1/me/videos/${encodeURIComponent(videoId)}/request-unpublish`;

        const res = await fetch(apiPath(endpoint), {
          method: "POST",
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }

        if (res.status === 404) {
          toast({
            variant: "info",
            title: "Publish requests not available yet.",
            description: "This server doesn’t support creator-initiated publish requests yet.",
          });
          return;
        }

        if (!res.ok) throw new Error(`Request failed: ${res.status}`);

        const now = new Date().toISOString();
        setPublishRequestOverrideById((prev) => ({
          ...prev,
          [videoId]: {
            status: action === "publish" ? "pending_publish" : "pending_unpublish",
            requestedAt: now,
          },
        }));

        toast({
          variant: "success",
          title: action === "publish" ? "Publish requested." : "Unpublish requested.",
        });

        setReloadNonce((n) => n + 1);
      } catch (e) {
        toast({
          variant: "error",
          title: "Request failed.",
          description: (e as Error).message || "Failed to submit request",
        });
      } finally {
        setPublishRequestBusyById((prev) => {
          const next = { ...prev };
          delete next[videoId];
          return next;
        });
      }
    },
    [authHeader, onUnauthorized, publishRequestBusyById, toast],
  );

  const list = useHybridList<VideoListItem>({
    enabled: Boolean(authHeader),
    key: `studio:${reloadNonce}:${q}:${status}:${sort}:${publishRequestStatus}`,
    endpoint: "/v1/me/videos",
    baseQuery,
    pageSize: PAGE_SIZE,
    maxLimit: MAX_LIMIT,
    headers: authHeader ? { Authorization: authHeader } : undefined,
    onUnauthorized,
    extractItems: extractVideoItems,
  });

  const items = useMemo(
    () => {
      const base = list.items.filter((it) => !deletedIds[it.videoId]);
      if (sort === "likes") {
        return [...base].sort((a, b) => {
          const al = typeof a.likeCount === "number" ? a.likeCount : Number(a.likeCount);
          const bl = typeof b.likeCount === "number" ? b.likeCount : Number(b.likeCount);
          const aLikes = Number.isFinite(al) && al >= 0 ? al : 0;
          const bLikes = Number.isFinite(bl) && bl >= 0 ? bl : 0;
          if (bLikes !== aLikes) return bLikes - aLikes;
          const ad = typeof a.createdAt === "string" ? new Date(a.createdAt).getTime() : 0;
          const bd = typeof b.createdAt === "string" ? new Date(b.createdAt).getTime() : 0;
          if (bd !== ad) return bd - ad;
          return b.videoId.localeCompare(a.videoId);
        });
      }
      return base;
    },
    [deletedIds, list.items, sort],
  );

  useEffect(() => {
    setSelectedById({});
    setBusyById({});
    setPublishRequestBusyById({});
    setPublishRequestOverrideById({});
    setDeletedIds({});
    setBulkBusy(false);
    setError(null);
    setTagsOverrideById({});
    setDetailsOverrideById({});
    setThumbnailOverrideById({});
  }, [publishRequestStatus, q, reloadNonce, sort, status]);

  const setUrlState = useCallback(
    (next: {
      q: string;
      status: StatusFilter;
      sort: StudioSort;
      publishRequestStatus: PublishRequestFilter;
    }) => {
      router.replace(
        `/studio${buildQueryString({
          q: next.q.trim() ? next.q.trim() : null,
          status: next.status !== "all" ? next.status : null,
          sort: next.sort !== "new" ? next.sort : null,
          publishRequestStatus: next.publishRequestStatus !== "all" ? next.publishRequestStatus : null,
        })}`,
      );
    },
    [router],
  );

  const deleteVideo = useCallback(
    async (videoId: string): Promise<"deleted" | "skipped" | "failed"> => {
      if (!authHeader) return "failed";
      if (busyById[videoId]) return "skipped";
      setBusyById((prev) => ({ ...prev, [videoId]: true }));

      try {
        const res = await fetch(apiPath(`/v1/me/videos/${encodeURIComponent(videoId)}`), {
          method: "DELETE",
          headers: { accept: "application/json", Authorization: authHeader },
        });

        if (res.status === 401 || res.status === 403) {
          clearStoredAuthToken();
          setToken(null);
          router.replace(loginHref("/studio"));
          return "failed";
        }
        if (res.status === 404) {
          setDeletedIds((prev) => ({ ...prev, [videoId]: true }));
          return "deleted";
        }
        if (res.status !== 204 && !res.ok) {
          return "failed";
        }

        setDeletedIds((prev) => ({ ...prev, [videoId]: true }));
        return "deleted";
      } catch {
        return "failed";
      } finally {
        setBusyById((prev) => {
          const next = { ...prev };
          delete next[videoId];
          return next;
        });
      }
    },
    [authHeader, busyById, router],
  );

  const onDeleteOne = useCallback(
    async (videoId: string) => {
      if (!authHeader) return;
      if (!confirm("Delete this video? This cannot be undone.")) return;

      const result = await deleteVideo(videoId);
      if (result === "deleted") {
        toast({ variant: "success", title: "Deleted." });
      } else if (result === "failed") {
        toast({ variant: "error", title: "Delete failed." });
      }
    },
    [authHeader, deleteVideo, toast],
  );

  const onCopyLink = useCallback(
    async (videoId: string) => {
      const url = `${window.location.origin}/watch/${encodeURIComponent(videoId)}`;
      const ok = await copyText(url);
      toast({
        variant: ok ? "success" : "error",
        title: ok ? "Copied watch link." : "Copy failed.",
      });
    },
    [toast],
  );

  const selectedIds = useMemo(
    () => Object.entries(selectedById).flatMap(([id, on]) => (on ? [id] : [])),
    [selectedById],
  );

  const onToggleAllVisible = useCallback(() => {
    if (items.length === 0) return;
    const allSelected = items.every((it) => selectedById[it.videoId]);
    if (allSelected) {
      setSelectedById({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const it of items) next[it.videoId] = true;
    setSelectedById(next);
  }, [items, selectedById]);

  const onBulkDelete = useCallback(async () => {
    if (!authHeader) return;
    if (bulkBusy) return;

    const ids = selectedIds.filter((id) => !deletedIds[id]);
    if (ids.length === 0) {
      toast({ variant: "info", title: "No videos selected." });
      return;
    }

    if (!confirm(`Delete ${ids.length} selected video(s)? This cannot be undone.`)) return;

    setBulkBusy(true);
    setError(null);

    let deleted = 0;
    let failed = 0;
    let skipped = 0;

    const queue = [...ids];
    const workers = Array.from({ length: Math.min(3, queue.length) }).map(async () => {
      while (queue.length > 0) {
        const id = queue.shift();
        if (!id) return;
        const res = await deleteVideo(id);
        if (res === "deleted") deleted += 1;
        else if (res === "skipped") skipped += 1;
        else failed += 1;
      }
    });

    try {
      await Promise.all(workers);
      setSelectedById({});

      const parts = [
        `${deleted} deleted`,
        failed ? `${failed} failed` : null,
        skipped ? `${skipped} skipped` : null,
      ].filter(Boolean);
      toast({
        variant: failed ? "error" : "success",
        title: "Bulk delete finished.",
        description: parts.join(" · "),
        durationMs: failed ? 7_000 : 4_000,
      });
    } finally {
      setBulkBusy(false);
    }
  }, [authHeader, bulkBusy, deleteVideo, deletedIds, selectedIds, toast]);

  const onBulkEditTags = useCallback(async () => {
    if (!authHeader) return;
    if (bulkBusy) return;

    const ids = selectedIds.filter((id) => !deletedIds[id]);
    if (ids.length === 0) {
      toast({ variant: "info", title: "No videos selected." });
      return;
    }

    const parsed = parseTagDraft(bulkTagsDraft);
    if (parsed.tags.length === 0) {
      toast({ variant: "error", title: "Enter at least one tag." });
      return;
    }
    if (parsed.hadInvalid) {
      toast({ variant: "info", title: "Some invalid tags were ignored." });
    }

    setBulkBusy(true);
    setError(null);

    const itemById = new Map(items.map((it) => [it.videoId, it]));
    const queue = [...ids];

    let updated = 0;
    let skipped = 0;
    let failed = 0;
    let aborted = false;

    const workers = Array.from({ length: Math.min(3, queue.length) }).map(async () => {
      while (queue.length > 0) {
        if (aborted) return;
        const id = queue.shift();
        if (!id) return;

        const currentItem = itemById.get(id) ?? null;
        const currentRaw = tagsOverrideById[id] ?? (Array.isArray(currentItem?.tags) ? currentItem?.tags : null);
        const current = normalizeTagList(currentRaw);
        const draftTags = parsed.tags;

        const next = (() => {
          if (bulkTagsMode === "replace") return normalizeTagList(draftTags);
          if (bulkTagsMode === "remove") return current.filter((t) => !draftTags.includes(t));

          const merged: string[] = [];
          const seen = new Set<string>();
          for (const t of current) {
            if (seen.has(t)) continue;
            seen.add(t);
            merged.push(t);
            if (merged.length >= 10) return merged;
          }
          for (const t of draftTags) {
            if (seen.has(t)) continue;
            seen.add(t);
            merged.push(t);
            if (merged.length >= 10) break;
          }
          return merged;
        })();

        if (next.length === current.length && next.every((t, i) => t === current[i])) {
          skipped += 1;
          continue;
        }

        try {
          const res = await fetch(apiPath(`/v1/me/videos/${encodeURIComponent(id)}`), {
            method: "PATCH",
            headers: {
              accept: "application/json",
              "content-type": "application/json",
              Authorization: authHeader,
            },
            body: JSON.stringify({ tags: next }),
          });

          if (res.status === 401 || res.status === 403) {
            aborted = true;
            onUnauthorized();
            return;
          }

          if (!res.ok) {
            failed += 1;
            continue;
          }

          updated += 1;
          setTagsOverrideById((prev) => ({ ...prev, [id]: next }));
        } catch {
          failed += 1;
        }
      }
    });

    try {
      await Promise.all(workers);
      toast({
        variant: failed ? "error" : "success",
        title: "Bulk tag edit finished.",
        description: [`${updated} updated`, skipped ? `${skipped} skipped` : null, failed ? `${failed} failed` : null]
          .filter(Boolean)
          .join(" · "),
        durationMs: failed ? 7_000 : 4_000,
      });
    } finally {
      setBulkBusy(false);
    }
  }, [
    authHeader,
    bulkBusy,
    bulkTagsDraft,
    bulkTagsMode,
    deletedIds,
    items,
    onUnauthorized,
    selectedIds,
    tagsOverrideById,
    toast,
  ]);

  const onBulkRequestPublish = useCallback(
    async (action: "publish" | "unpublish") => {
      if (!authHeader) return;
      if (bulkBusy) return;

      const ids = selectedIds.filter((id) => !deletedIds[id]);
      if (ids.length === 0) {
        toast({ variant: "info", title: "No videos selected." });
        return;
      }

      if (
        !confirm(
          action === "publish"
            ? `Request publish for ${ids.length} selected video(s)?`
            : `Request unpublish for ${ids.length} selected video(s)?`,
        )
      ) {
        return;
      }

      const itemById = new Map(items.map((it) => [it.videoId, it]));
      const queue = [...ids];

      let requested = 0;
      let skipped = 0;
      let failed = 0;
      let aborted = false;
      let notAvailable = false;

      setBulkBusy(true);
      setError(null);

      const workers = Array.from({ length: Math.min(3, queue.length) }).map(async () => {
        while (queue.length > 0) {
          if (aborted) return;
          const id = queue.shift();
          if (!id) return;

          const currentItem = itemById.get(id) ?? null;
          if (!currentItem) {
            skipped += 1;
            continue;
          }

          if (action === "publish" && currentItem.status !== "ready") {
            skipped += 1;
            continue;
          }
          if (action === "unpublish" && currentItem.status !== "published") {
            skipped += 1;
            continue;
          }

          const requestOverride = publishRequestOverrideById[id] ?? null;
          const requestStatusRaw = (requestOverride?.status ?? currentItem.publishRequestStatus ?? "")
            .trim()
            .toLowerCase();
          const requestPending =
            Boolean(requestStatusRaw && requestStatusRaw !== "none") &&
            (requestStatusRaw.includes("pending") || requestStatusRaw.includes("requested"));
          if (requestPending) {
            skipped += 1;
            continue;
          }

          const endpoint =
            action === "publish"
              ? `/v1/me/videos/${encodeURIComponent(id)}/request-publish`
              : `/v1/me/videos/${encodeURIComponent(id)}/request-unpublish`;

          try {
            const res = await fetch(apiPath(endpoint), {
              method: "POST",
              headers: { accept: "application/json", Authorization: authHeader },
            });

            if (res.status === 401 || res.status === 403) {
              aborted = true;
              onUnauthorized();
              return;
            }

            if (res.status === 404) {
              notAvailable = true;
              aborted = true;
              return;
            }

            if (!res.ok) {
              failed += 1;
              continue;
            }

            requested += 1;
            const now = new Date().toISOString();
            setPublishRequestOverrideById((prev) => ({
              ...prev,
              [id]: {
                status: action === "publish" ? "pending_publish" : "pending_unpublish",
                requestedAt: now,
              },
            }));
          } catch {
            failed += 1;
          }
        }
      });

      try {
        await Promise.all(workers);

        if (notAvailable) {
          toast({
            variant: "info",
            title: "Publish requests not available yet.",
            description: "This server doesn’t support creator-initiated publish requests yet.",
          });
          return;
        }

        toast({
          variant: failed ? "error" : "success",
          title: action === "publish" ? "Bulk publish request finished." : "Bulk unpublish request finished.",
          description: [
            `${requested} requested`,
            skipped ? `${skipped} skipped` : null,
            failed ? `${failed} failed` : null,
          ]
            .filter(Boolean)
            .join(" · "),
          durationMs: failed ? 7_000 : 4_000,
        });

        if (requested > 0) setReloadNonce((n) => n + 1);
      } finally {
        setBulkBusy(false);
      }
    },
    [
      authHeader,
      bulkBusy,
      deletedIds,
      items,
      onUnauthorized,
      publishRequestOverrideById,
      selectedIds,
      toast,
    ],
  );

  if (!authChecked) {
    return <div className={cx("h-44", ui.skeleton)} />;
  }

  if (!authHeader) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Studio</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage your uploads (private, unlisted, and published).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/upload" className={cx(ui.button.base, ui.button.primary, ui.button.sm)}>
            Upload
          </Link>
          <Link href="/" className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
            Browse
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const el = e.currentTarget.querySelector("input");
            const value = el && "value" in el ? String(el.value ?? "") : "";
            setUrlState({ q: value, status, sort, publishRequestStatus });
          }}
          className="flex w-full max-w-xl items-center gap-2"
        >
          <input
            defaultValue={q}
            placeholder="Search your videos…"
            className={ui.control.base}
            aria-label="Search videos"
          />
          <button
            type="submit"
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-surface p-1 text-sm">
            {STATUS_TABS.map((t) => {
              const active = status === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setUrlState({ q, status: t.key, sort, publishRequestStatus })}
                  className={
                    active
                      ? cx(
                          ui.button.base,
                          ui.button.secondary,
                          ui.button.sm,
                          "bg-background shadow-sm",
                        )
                      : cx(ui.button.base, ui.button.ghost, ui.button.sm)
                  }
                  aria-pressed={active}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
          <select
            value={sort}
            onChange={(e) => {
              const raw = e.target.value;
              const next: StudioSort = raw === "views" || raw === "likes" ? raw : "new";
              setUrlState({ q, status, sort: next, publishRequestStatus });
            }}
            className={cx(ui.control.base, "h-10")}
            aria-label="Sort videos"
          >
            <option value="new">Newest</option>
            <option value="views">Most views</option>
            <option value="likes">Most likes</option>
          </select>
          <select
            value={publishRequestStatus}
            onChange={(e) => {
              const raw = e.target.value;
              const next: PublishRequestFilter =
                raw === "any" || raw === "publish_requested" || raw === "unpublish_requested" || raw === "rejected"
                  ? raw
                  : "all";
              setUrlState({ q, status, sort, publishRequestStatus: next });
            }}
            className={cx(ui.control.base, "h-10")}
            aria-label="Filter publish requests"
          >
            <option value="all">All videos</option>
            <option value="any">Requests: any</option>
            <option value="publish_requested">Requests: publish</option>
            <option value="unpublish_requested">Requests: unpublish</option>
            <option value="rejected">Requests: rejected</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button
            type="button"
            onClick={onToggleAllVisible}
            className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
          >
            {items.length > 0 && items.every((it) => selectedById[it.videoId])
              ? "Clear selection"
              : "Select visible"}
          </button>
          <span className="text-muted-foreground">
            {selectedIds.length} selected · {items.length} shown
            {list.hasMore ? " · more available" : ""}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedById({})}
            disabled={selectedIds.length === 0 || bulkBusy}
            className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => void onBulkDelete()}
            disabled={selectedIds.length === 0 || bulkBusy}
            className={cx(ui.button.base, ui.button.destructive, ui.button.sm)}
          >
            {bulkBusy ? "Deleting…" : "Delete selected"}
          </button>
        </div>
      </div>

      {selectedIds.length > 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="text-sm font-medium">Bulk tags</div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  value={bulkTagsMode}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setBulkTagsMode(raw === "remove" || raw === "replace" ? raw : "append");
                  }}
                  className={cx(ui.control.base, "h-10 sm:w-40")}
                  disabled={bulkBusy}
                  aria-label="Bulk tag edit mode"
                >
                  <option value="append">Append</option>
                  <option value="remove">Remove</option>
                  <option value="replace">Replace</option>
                </select>
                <input
                  value={bulkTagsDraft}
                  onChange={(e) => setBulkTagsDraft(e.target.value)}
                  placeholder="Tags (comma-separated)…"
                  className={cx(ui.control.base, "h-10 sm:flex-1")}
                  disabled={bulkBusy}
                />
                <button
                  type="button"
                  onClick={() => void onBulkEditTags()}
                  disabled={bulkBusy}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                >
                  {bulkBusy ? "Working…" : "Apply"}
                </button>
              </div>
              <div className="text-xs text-muted-foreground">
                Max 10 tags · 1–24 chars · normalized lowercase
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-sm font-medium">Bulk publish requests</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void onBulkRequestPublish("publish")}
                  disabled={bulkBusy}
                  className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
                >
                  {bulkBusy ? "Working…" : "Request publish"}
                </button>
                <button
                  type="button"
                  onClick={() => void onBulkRequestPublish("unpublish")}
                  disabled={bulkBusy}
                  className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
                >
                  {bulkBusy ? "Working…" : "Request unpublish"}
                </button>
              </div>
              <div className="text-xs text-muted-foreground">
                Only <span className="text-foreground">Ready</span> videos can request publish; only{" "}
                <span className="text-foreground">Published</span> videos can request unpublish.
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {error ? <ErrorState title="Studio error" message={error} /> : null}

      {list.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className={cx("h-56", ui.skeleton)} />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState title="Couldn’t load Studio" message={list.error} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No videos yet"
          description="Upload an MP4 to start your library."
          actions={
            <Link
              href="/upload"
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Upload
            </Link>
          }
        />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {items.map((v) => {
              const requestOverride = publishRequestOverrideById[v.videoId] ?? null;
              const requestStatusRaw = (requestOverride?.status ?? v.publishRequestStatus ?? "")
                .trim()
                .toLowerCase();
              const showRequestStatus = Boolean(requestStatusRaw && requestStatusRaw !== "none");
              const requestPending =
                showRequestStatus &&
                (requestStatusRaw.includes("pending") || requestStatusRaw.includes("requested"));

              const busy =
                Boolean(busyById[v.videoId]) ||
                Boolean(publishRequestBusyById[v.videoId]) ||
                bulkBusy;
              const selected = Boolean(selectedById[v.videoId]);
              const when = formatWhen(v.publishedAt) ?? formatWhen(v.createdAt) ?? "—";
              const statusLabel = toStatusLabel(v.status);
              const tags = tagsOverrideById[v.videoId] ?? (Array.isArray(v.tags) ? v.tags : null);
              const details = detailsOverrideById[v.videoId];
              const title = details?.title ?? v.title;
              const description = details?.description ?? v.description;
              const thumbnailUrl = thumbnailOverrideById[v.videoId] ?? v.thumbnailUrl;

              const viewsRaw = typeof v.viewCount === "number" ? v.viewCount : Number(v.viewCount);
              const viewsCount =
                Number.isFinite(viewsRaw) && viewsRaw >= 0 ? Math.floor(viewsRaw) : null;
              const viewsLabel =
                viewsCount === null ? "—" : formatViewCount(viewsCount) ?? String(viewsCount);

              const likesRaw = typeof v.likeCount === "number" ? v.likeCount : Number(v.likeCount);
              const likesCount =
                Number.isFinite(likesRaw) && likesRaw >= 0 ? Math.floor(likesRaw) : null;
              const likesLabel =
                likesCount === null ? "—" : formatViewCount(likesCount) ?? String(likesCount);

              return (
                <div
                  key={v.videoId}
                  className="overflow-hidden rounded-2xl border border-border bg-surface"
                >
                  <div className="relative">
                    <VideoCover thumbnailUrl={thumbnailUrl} status={v.status} showStatus />
                    <label className="absolute left-2 top-2">
                      <span className="sr-only">Select</span>
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={(e) => {
                          const on = e.target.checked;
                          setSelectedById((prev) => ({ ...prev, [v.videoId]: on }));
                        }}
                        className={cx(
                          "size-4 rounded border border-border bg-surface/80",
                          "accent-[color:var(--accent)]",
                        )}
                        disabled={busy}
                      />
                    </label>
                  </div>

                  <div className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">{title}</div>
                        <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {description || "—"}
                        </div>
                        <div className="mt-2 text-xs text-muted-foreground">
                          {viewsLabel} views • {likesLabel} likes
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{when}</span>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {showRequestStatus ? (
                          <span
                            className={cx(
                              "rounded-full border px-2 py-1 text-[10px] font-semibold",
                              requestBadgeClass(requestStatusRaw),
                            )}
                          >
                            {toRequestLabel(requestStatusRaw)}
                          </span>
                        ) : null}
                        <span
                          className={cx(
                            "rounded-full border px-2 py-1 font-medium",
                            statusBadgeClass(v.status),
                          )}
                        >
                          {statusLabel}
                        </span>
                      </div>
                    </div>

                    {showRequestStatus && requestStatusRaw.includes("reject") && v.publishRequestNote ? (
                      <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-100">
                        <span className="font-semibold">Rejected:</span>{" "}
                        <span className="text-red-100/90">{v.publishRequestNote}</span>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Link
                        href={`/watch/${encodeURIComponent(v.videoId)}`}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                      >
                        Open
                      </Link>
                      {v.status === "ready" ? (
                        <button
                          type="button"
                          onClick={() => void requestPublish(v.videoId, "publish")}
                          className={cx(ui.button.base, ui.button.primary, ui.button.xs)}
                          disabled={busy || requestPending}
                        >
                          {publishRequestBusyById[v.videoId]
                            ? "Requesting…"
                            : requestPending
                              ? "Requested"
                              : "Request publish"}
                        </button>
                      ) : null}
                      {v.status === "published" ? (
                        <button
                          type="button"
                          onClick={() => void requestPublish(v.videoId, "unpublish")}
                          className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                          disabled={busy || requestPending}
                        >
                          {publishRequestBusyById[v.videoId]
                            ? "Requesting…"
                            : requestPending
                              ? "Requested"
                              : "Request unpublish"}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void onCopyLink(v.videoId)}
                        className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
                        disabled={busy}
                      >
                        Copy link
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteOne(v.videoId)}
                        className={cx(ui.button.base, ui.button.destructive, ui.button.xs)}
                        disabled={busy}
                      >
                        Delete
                      </button>
                    </div>

                    {authHeader ? (
                      <StudioDetailsEditor
                        videoId={v.videoId}
                        initialTitle={title}
                        initialDescription={description ?? ""}
                        authHeader={authHeader}
                        disabled={busy}
                        onUnauthorized={onUnauthorized}
                        onSaved={(next) =>
                          setDetailsOverrideById((prev) => ({ ...prev, [v.videoId]: next }))
                        }
                      />
                    ) : null}

                    {authHeader ? (
                      <StudioTagsEditor
                        videoId={v.videoId}
                        initialTags={tags}
                        authHeader={authHeader}
                        disabled={busy}
                        onUnauthorized={onUnauthorized}
                        onSaved={(next) =>
                          setTagsOverrideById((prev) => ({ ...prev, [v.videoId]: next }))
                        }
                      />
                    ) : null}

                    {authHeader ? (
                      <StudioStoryboardThumbnailPicker
                        videoId={v.videoId}
                        authHeader={authHeader}
                        disabled={busy}
                        onUnauthorized={onUnauthorized}
                        onThumbnailUrl={(url) =>
                          setThumbnailOverrideById((prev) => ({ ...prev, [v.videoId]: url }))
                        }
                      />
                    ) : null}

                    {authHeader ? (
                      <StudioCaptionsManager
                        videoId={v.videoId}
                        authHeader={authHeader}
                        disabled={busy}
                        onUnauthorized={onUnauthorized}
                      />
                    ) : null}

                    {authHeader ? (
                      <StudioChaptersEditor
                        videoId={v.videoId}
                        authHeader={authHeader}
                        disabled={busy}
                        onUnauthorized={onUnauthorized}
                      />
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {list.hasMore ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={list.loadMore}
                disabled={list.loadingMore}
                className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
              >
                {list.loadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
