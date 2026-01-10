export type VideoListItem = {
  videoId: string;
  title: string;
  description: string;
  status: string;
  publishedAt?: string | null;
  createdAt?: string | null;
  publishRequestStatus?: string | null;
  publishRequestedAt?: string | null;
  publishRequestNote?: string | null;
  thumbnailUrl?: string | null;
  creatorUserId?: string | null;
  creatorDisplayName?: string | null;
  creatorAvatarUrl?: string | null;
  viewCount?: number | null;
  likeCount?: number | null;
  likedByMe?: boolean;
  watchedByMe?: boolean;
  tags?: string[] | null;
};

export type VideoListResponse = {
  items?: VideoListItem[];
  videos?: VideoListItem[]; // legacy alias
};

export function extractVideoItems(data: unknown): VideoListItem[] {
  if (!data || typeof data !== "object") return [];
  const obj = data as VideoListResponse;
  const items = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.videos)
      ? obj.videos
      : [];

  return items.filter((it): it is VideoListItem => {
    if (!it || typeof it !== "object") return false;
    return typeof (it as VideoListItem).videoId === "string";
  });
}
