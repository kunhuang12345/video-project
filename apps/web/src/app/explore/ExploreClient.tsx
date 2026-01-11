"use client";

import Link from "next/link";

import { cx, ui } from "@/app/_components/ui/uiClasses";

const cardClass = cx(
  "block rounded-2xl border border-border bg-surface p-4",
  "hover:bg-surface-2",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
);

export default function ExploreClient() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Explore</h1>
        <p className="text-sm text-muted-foreground">Browse what’s popular.</p>
      </div>

      <div className="grid gap-3">
        <Link href="/explore/trending?uploaded=week" className={cardClass}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Trending</div>
              <div className="mt-1 text-sm text-muted-foreground">Most viewed</div>
            </div>
            <div className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
              Open
            </div>
          </div>
        </Link>

        <Link href="/explore/top-liked?publishedWithinDays=30" className={cardClass}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Top liked</div>
              <div className="mt-1 text-sm text-muted-foreground">Most liked</div>
            </div>
            <div className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
              Open
            </div>
          </div>
        </Link>
      </div>
    </div>
  );
}

