import Link from "next/link";

import { formatWhen } from "@/lib/formatWhen";
import type { VideoListItem } from "@/lib/videoModels";
import VideoCover from "./VideoCover";
import { highlightText } from "./ui/highlight";

export default function VideoCard({
  video,
  href,
  showStatus = false,
  highlightQuery,
}: {
  video: VideoListItem;
  href: string;
  showStatus?: boolean;
  highlightQuery?: string;
}) {
  const when = formatWhen(video.publishedAt) ?? formatWhen(video.createdAt) ?? "—";
  const title = highlightQuery ? highlightText(video.title, highlightQuery) : video.title;
  const description = video.description
    ? highlightQuery
      ? highlightText(video.description, highlightQuery)
      : video.description
    : "—";

  return (
    <Link
      href={href}
      className="group overflow-hidden rounded-2xl border border-border bg-surface transition hover:border-muted-foreground/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <VideoCover
        thumbnailUrl={video.thumbnailUrl}
        status={video.status}
        showStatus={showStatus}
      />

      <div className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{title}</div>
            <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
              {description}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{when}</span>
          <span className="text-muted-foreground group-hover:text-foreground">
            Watch →
          </span>
        </div>
      </div>
    </Link>
  );
}
