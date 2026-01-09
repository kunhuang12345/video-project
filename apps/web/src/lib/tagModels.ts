export type TagListItem = {
  tag: string;
  publishedVideoCount: number;
};

type TagListResponse = {
  items?: unknown[];
  tags?: unknown[]; // legacy alias
};

export function extractTagItems(data: unknown): TagListItem[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as TagListResponse;
  const items = Array.isArray(raw.items)
    ? raw.items
    : Array.isArray(raw.tags)
      ? raw.tags
      : [];

  return items
    .map((it): TagListItem | null => {
      if (!it || typeof it !== "object") return null;
      const obj = it as Record<string, unknown>;
      const tag = typeof obj.tag === "string" ? obj.tag.trim() : "";
      if (!tag) return null;
      const count =
        typeof obj.publishedVideoCount === "number"
          ? obj.publishedVideoCount
          : typeof obj.count === "number"
            ? obj.count
            : null;
      if (count === null || !Number.isFinite(count) || count < 0) return null;
      return { tag, publishedVideoCount: Math.floor(count) };
    })
    .filter((it): it is TagListItem => Boolean(it));
}

