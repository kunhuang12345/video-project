"use client";

import type { VideoSort } from "@/lib/p5Discoverability";
import { cx, ui } from "./ui/uiClasses";

export default function VideoSortToggle({
  sort,
  onChange,
  size = "sm",
  className,
}: {
  sort: VideoSort;
  onChange: (next: VideoSort) => void;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const buttonSize =
    size === "xs" ? ui.button.xs : size === "md" ? ui.button.md : ui.button.sm;

  return (
    <div
      className={cx(
        "inline-flex rounded-xl border border-border bg-surface p-1 text-sm",
        className,
      )}
      role="group"
      aria-label="Sort"
    >
      {(
        [
          { key: "new" as const, label: "Newest" },
          { key: "views" as const, label: "Most viewed" },
        ] as const
      ).map((item) => {
        const isActive = sort === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onChange(item.key)}
            className={
              isActive
                ? cx(
                    ui.button.base,
                    ui.button.secondary,
                    buttonSize,
                    "bg-background shadow-sm",
                  )
                : cx(ui.button.base, ui.button.ghost, buttonSize)
            }
            aria-pressed={isActive}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

