export type GroupListItem = {
  groupId: string;
  name: string;
  videoCount?: number;
  coverThumbnailUrl?: string | null;
  ownerEmail?: string;
};

export type GroupListResponse = {
  items?: unknown[];
  groups?: unknown[]; // legacy alias if API uses it
};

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

      const videoCount =
        typeof raw.videoCount === "number"
          ? raw.videoCount
          : typeof raw.count === "number"
            ? raw.count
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

      return { groupId, name, videoCount, coverThumbnailUrl, ownerEmail };
    })
    .filter((it): it is GroupListItem => Boolean(it));
}
