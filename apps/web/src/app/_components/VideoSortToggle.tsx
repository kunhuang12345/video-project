"use client";

import type { VideoSort } from "@/lib/p5Discoverability";
import { cx, ui } from "./ui/uiClasses";
import { useMemo } from "react";

export default function VideoSortToggle({
  sort,
  onChange,
  allowLikes = true,
  size = "sm",
  className,
}: {
  sort: VideoSort;
  onChange: (next: VideoSort) => void;
  allowLikes?: boolean;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const buttonSize =
    size === "xs" ? ui.button.xs : size === "md" ? ui.button.md : ui.button.sm;

  const items = useMemo(() => {
    const base: Array<{ key: VideoSort; label: string }> = [
      { key: "new", label: "Newest" },
      { key: "views", label: "Most viewed" },
    ];
    if (allowLikes) base.push({ key: "likes", label: "Most liked" });
    return base;
  }, [allowLikes]);

  return (
    <div
      className={cx(
        "inline-flex rounded-xl border border-border bg-surface p-1 text-sm",
        className,
      )}
      role="group"
      aria-label="Sort"
    >
      {items.map((item) => {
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
