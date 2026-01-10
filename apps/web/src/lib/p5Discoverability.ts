export type VideoSort = "new" | "views" | "likes";

export function parseVideoSort(value: string | null | undefined): VideoSort {
  const raw = (value ?? "").trim().toLowerCase();
  if (raw === "likes" || raw === "like") return "likes";
  if (raw === "views" || raw === "view") return "views";
  if (raw === "new" || raw === "newest") return "new";
  return "new";
}

export function sortToParam(sort: VideoSort): string | null {
  return sort === "new" ? null : sort;
}

export function formatViewCount(value: unknown): string | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  const rounded = Math.floor(n);

  try {
    return new Intl.NumberFormat("en-US", {
      notation: "compact",
      compactDisplay: "short",
      maximumFractionDigits: 1,
    }).format(rounded);
  } catch {
    return String(rounded);
  }
}

export function shortId(value: string, size = 6): string {
  const trimmed = value.trim();
  if (trimmed.length <= size) return trimmed;
  return trimmed.slice(0, size);
}

export function extractTagFromSearchQuery(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("#")) {
    const tag = trimmed.slice(1).trim();
    return tag ? tag : null;
  }

  const m = /^tag:(.+)$/i.exec(trimmed);
  if (!m) return null;
  const tag = (m[1] ?? "").trim();
  return tag ? tag : null;
}

export function normalizeTag(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.toLowerCase();
  if (normalized.length < 1 || normalized.length > 24) return null;
  return normalized;
}
