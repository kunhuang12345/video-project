import Link from "next/link";

import type { GroupListItem } from "@/lib/groupModels";
import VideoCover from "./VideoCover";
import { highlightText } from "./ui/highlight";

export default function GroupCard({
  group,
  href,
  highlightQuery,
}: {
  group: GroupListItem;
  href: string;
  highlightQuery?: string;
}) {
  const countLabel =
    typeof group.videoCount === "number"
      ? `${group.videoCount} video${group.videoCount === 1 ? "" : "s"}`
      : "—";
  const name = highlightQuery ? highlightText(group.name, highlightQuery) : group.name;

  return (
    <Link
      href={href}
      className="group overflow-hidden rounded-2xl border border-border bg-surface transition hover:border-muted-foreground/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <VideoCover thumbnailUrl={group.coverThumbnailUrl} />

      <div className="space-y-2 p-4">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{name}</div>
          <div className="mt-1 text-xs text-muted-foreground">{countLabel}</div>
        </div>

        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="text-muted-foreground group-hover:text-foreground">
            Open →
          </span>
        </div>
      </div>
    </Link>
  );
}
