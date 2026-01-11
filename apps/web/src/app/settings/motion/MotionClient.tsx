"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";

const STORAGE_KEY = "vedio.reducedMotion.v1";

function applyReducedMotion(enabled: boolean) {
  const root = document.documentElement;
  if (enabled) {
    root.dataset.reducedMotion = "1";
    return;
  }
  root.removeAttribute("data-reduced-motion");
}

function readStoredReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export default function MotionClient() {
  const { toast } = useToast();
  const [enabled, setEnabled] = useState<boolean>(() => readStoredReducedMotion());

  useEffect(() => applyReducedMotion(enabled), [enabled]);

  const onToggle = (next: boolean) => {
    setEnabled(next);
    applyReducedMotion(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
    toast({ variant: "info", title: "Motion preference updated." });
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Motion</h1>
          <p className="text-sm text-muted-foreground">Accessibility preferences.</p>
        </div>
        <Link
          href="/settings"
          className={[ui.button.base, ui.button.secondary, ui.button.sm].join(" ")}
        >
          Back
        </Link>
      </div>

      <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className={ui.control.checkbox}
            checked={enabled}
            onChange={(e) => onToggle(e.target.checked)}
          />
          <span className="space-y-1">
            <span className="block text-sm font-medium text-foreground">
              Reduced motion
            </span>
            <span className="block text-sm text-muted-foreground">
              Minimizes UI animations and transitions on this device.
            </span>
          </span>
        </label>
      </div>
    </div>
  );
}

