"use client";

import Link from "next/link";

import { cx, ui } from "@/app/_components/ui/uiClasses";

const cardClass = cx(
  "block rounded-2xl border border-border bg-surface p-4",
  "hover:bg-surface-2",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
);

export default function SettingsClient() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Preferences are stored on this device.
        </p>
      </div>

      <div className="grid gap-3">
        <Link href="/settings/appearance" className={cardClass}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Appearance</div>
              <div className="mt-1 text-sm text-muted-foreground">Theme</div>
            </div>
            <div className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
              Open
            </div>
          </div>
        </Link>

        <Link href="/settings/motion" className={cardClass}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Motion</div>
              <div className="mt-1 text-sm text-muted-foreground">Reduced motion</div>
            </div>
            <div className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
              Open
            </div>
          </div>
        </Link>

        <Link href="/settings/playback" className={cardClass}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Playback defaults</div>
              <div className="mt-1 text-sm text-muted-foreground">
                Autoplay, speed, captions
              </div>
            </div>
            <div className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
              Open
            </div>
          </div>
        </Link>

        <Link href="/settings/push" className={cardClass}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Push notifications</div>
              <div className="mt-1 text-sm text-muted-foreground">Opt-in + test</div>
            </div>
            <div className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}>
              Open
            </div>
          </div>
        </Link>

        <Link href="/settings/export" className={cardClass}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Export data</div>
              <div className="mt-1 text-sm text-muted-foreground">History, likes, watch later</div>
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
