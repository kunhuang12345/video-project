"use client";

import Link from "next/link";

import VideoCover from "@/app/_components/VideoCover";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import type { GroupListItem } from "@/lib/groupModels";

export default function OwnerGroupCard({
  group,
  href,
  onCopyLink,
  onRename,
  onDelete,
  busy,
}: {
  group: GroupListItem;
  href: string;
  onCopyLink: () => void;
  onRename: () => void;
  onDelete: () => void;
  busy?: boolean;
}) {
  const countLabel =
    typeof group.videoCount === "number"
      ? `${group.videoCount} video${group.videoCount === 1 ? "" : "s"}`
      : "—";

  const visibilityLabel =
    group.visibility === "public"
      ? "Public"
      : group.visibility === "unlisted"
        ? "Unlisted"
        : group.visibility === "private"
          ? "Private"
          : null;

  return (
    <div
      className={[
        "overflow-hidden rounded-2xl border border-border bg-surface transition hover:border-muted-foreground/40 hover:bg-surface-2",
        busy ? "opacity-75" : "",
      ].join(" ")}
    >
      <Link
        href={href}
        className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <VideoCover thumbnailUrl={group.coverThumbnailUrl} />
        <div className="space-y-2 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="min-w-0 truncate text-sm font-semibold">{group.name}</div>
              {visibilityLabel ? (
                <span className="shrink-0 rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {visibilityLabel}
                </span>
              ) : null}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">{countLabel}</div>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="text-muted-foreground group-hover:text-foreground">Open →</span>
          </div>
        </div>
      </Link>

      <div className="border-t border-border bg-surface/40 p-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onCopyLink}
            className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
            disabled={busy}
          >
            Copy link
          </button>
          <button
            type="button"
            onClick={onRename}
            className={cx(ui.button.base, ui.button.secondary, ui.button.xs)}
            disabled={busy}
          >
            Rename
          </button>
          <button
            type="button"
            onClick={onDelete}
            className={cx(ui.button.base, ui.button.destructive, ui.button.xs)}
            disabled={busy}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
