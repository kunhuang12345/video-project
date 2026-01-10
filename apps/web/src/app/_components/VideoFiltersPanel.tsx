"use client";

import { useMemo } from "react";

import type { VideoSort } from "@/lib/p5Discoverability";
import type { DurationFilter, UploadedFilter } from "@/lib/videoFilters";

import VideoSortToggle from "./VideoSortToggle";
import { cx, ui } from "./ui/uiClasses";

export default function VideoFiltersPanel({
  sort,
  duration,
  uploaded,
  unwatched,
  showDuration = true,
  showUploaded = true,
  allowUnwatched = true,
  onChange,
  className,
}: {
  sort: VideoSort;
  duration: DurationFilter;
  uploaded: UploadedFilter;
  unwatched: boolean;
  showDuration?: boolean;
  showUploaded?: boolean;
  allowUnwatched?: boolean;
  onChange: (next: {
    sort: VideoSort;
    duration: DurationFilter;
    uploaded: UploadedFilter;
    unwatched: boolean;
  }) => void;
  className?: string;
}) {
  const durationOptions = useMemo(
    () =>
      [
        { value: "" as const, label: "Any length" },
        { value: "short" as const, label: "Short" },
        { value: "medium" as const, label: "Medium" },
        { value: "long" as const, label: "Long" },
      ] satisfies Array<{ value: DurationFilter; label: string }>,
    [],
  );

  const uploadedOptions = useMemo(
    () =>
      [
        { value: "" as const, label: "Any time" },
        { value: "today" as const, label: "Today" },
        { value: "week" as const, label: "This week" },
        { value: "month" as const, label: "This month" },
        { value: "year" as const, label: "This year" },
      ] satisfies Array<{ value: UploadedFilter; label: string }>,
    [],
  );

  return (
    <div className={cx("rounded-2xl border border-border bg-surface p-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <VideoSortToggle
            sort={sort}
            onChange={(next) => onChange({ sort: next, duration, uploaded, unwatched })}
          />

          {showDuration ? (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Duration</span>
              <select
                value={duration}
                onChange={(e) =>
                  onChange({ sort, duration: e.target.value as DurationFilter, uploaded, unwatched })
                }
                className={cx(ui.control.base, "h-10 w-40")}
                aria-label="Duration filter"
              >
                {durationOptions.map((opt) => (
                  <option key={opt.value || "any"} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {showUploaded ? (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Uploaded</span>
              <select
                value={uploaded}
                onChange={(e) =>
                  onChange({ sort, duration, uploaded: e.target.value as UploadedFilter, unwatched })
                }
                className={cx(ui.control.base, "h-10 w-40")}
                aria-label="Uploaded filter"
              >
                {uploadedOptions.map((opt) => (
                  <option key={opt.value || "any"} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {allowUnwatched ? (
            <label className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={unwatched}
                onChange={(e) => onChange({ sort, duration, uploaded, unwatched: e.target.checked })}
                className={ui.control.checkbox}
              />
              <span className="text-muted-foreground">Unwatched only</span>
            </label>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => onChange({ sort: "new", duration: "", uploaded: "", unwatched: false })}
          className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
        >
          Reset
        </button>
      </div>
    </div>
  );
}

