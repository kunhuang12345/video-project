export type GroupVisibility = "private" | "unlisted" | "public";

export type GroupListItem = {
  groupId: string;
  name: string;
  description?: string;
  visibility?: GroupVisibility;
  videoCount?: number;
  publishedCount?: number;
  coverThumbnailUrl?: string | null;
  ownerEmail?: string;
  hiddenAt?: string | null;
};

export type GroupListResponse = {
  items?: unknown[];
  groups?: unknown[]; // legacy alias if API uses it
};

function parseVisibility(raw: unknown): GroupVisibility | undefined {
  if (raw === "private" || raw === "unlisted" || raw === "public") return raw;
  return undefined;
}

export function extractGroupItems(data: unknown): GroupListItem[] {
  if (!data || typeof data !== "object") return [];
  const obj = data as GroupListResponse;
  const items = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.groups)
      ? obj.groups
      : [];

  return items
    .map((it): GroupListItem | null => {
      if (!it || typeof it !== "object") return null;
      const raw = it as Record<string, unknown>;
      const groupId =
        typeof raw.groupId === "string"
          ? raw.groupId
          : typeof raw.id === "string"
            ? raw.id
            : null;
      const name = typeof raw.name === "string" ? raw.name : null;
      if (!groupId || !name) return null;

      const visibility = parseVisibility(raw.visibility);

      const description =
        typeof raw.description === "string" ? raw.description : undefined;

      const videoCount =
        typeof raw.videoCount === "number"
          ? raw.videoCount
          : typeof raw.count === "number"
            ? raw.count
            : undefined;

      const publishedCount =
        typeof raw.publishedCount === "number"
          ? raw.publishedCount
          : typeof raw.published_count === "number"
            ? raw.published_count
            : undefined;

      const coverThumbnailUrl =
        typeof raw.coverThumbnailUrl === "string"
          ? raw.coverThumbnailUrl
          : typeof raw.thumbnailUrl === "string"
            ? raw.thumbnailUrl
            : raw.cover && typeof raw.cover === "object"
              ? typeof (raw.cover as Record<string, unknown>).thumbnailUrl ===
                "string"
                ? ((raw.cover as Record<string, unknown>)
                    .thumbnailUrl as string)
                : null
              : null;

      const ownerEmail =
        typeof raw.ownerEmail === "string" ? raw.ownerEmail : undefined;

      const hiddenAt =
        typeof raw.hiddenAt === "string"
          ? raw.hiddenAt
          : typeof raw.hidden_at === "string"
            ? raw.hidden_at
            : raw.hiddenAt === null || raw.hidden_at === null
              ? null
              : undefined;

      return {
        groupId,
        name,
        description,
        visibility,
        videoCount,
        publishedCount,
        coverThumbnailUrl,
        ownerEmail,
        hiddenAt,
      };
    })
    .filter((it): it is GroupListItem => Boolean(it));
}
