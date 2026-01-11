"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";

type ThemePreference = "system" | "light" | "dark";

const STORAGE_KEY = "vedio-theme";
const CHANGE_EVENT = "vedio:theme-changed";

function applyTheme(theme: ThemePreference) {
  const root = document.documentElement;
  if (theme === "system") {
    root.removeAttribute("data-theme");
    return;
  }
  root.dataset.theme = theme;
}

function readStoredTheme(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === "system" || raw === "light" || raw === "dark") return raw;
  } catch {
    // ignore
  }
  return "system";
}

export default function AppearanceClient() {
  const { toast } = useToast();
  const [theme, setTheme] = useState<ThemePreference>(() => readStoredTheme());

  useEffect(() => applyTheme(theme), [theme]);

  const onChange = (next: ThemePreference) => {
    setTheme(next);
    applyTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      // ignore
    }
    toast({ variant: "info", title: "Theme updated." });
  };

  const options = useMemo(
    () =>
      [
        { value: "system" as const, label: "System" },
        { value: "light" as const, label: "Light" },
        { value: "dark" as const, label: "Dark" },
      ] satisfies Array<{ value: ThemePreference; label: string }>,
    [],
  );

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Appearance</h1>
          <p className="text-sm text-muted-foreground">Theme preference for this device.</p>
        </div>
        <Link
          href="/settings"
          className={[ui.button.base, ui.button.secondary, ui.button.sm].join(" ")}
        >
          Back
        </Link>
      </div>

      <div className="space-y-2 rounded-2xl border border-border bg-surface p-4">
        <label className="block text-sm font-medium text-foreground" htmlFor="theme">
          Theme
        </label>
        <select
          id="theme"
          className={ui.control.base}
          value={theme}
          onChange={(e) => onChange(e.target.value as ThemePreference)}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <div className="text-sm text-muted-foreground">
          System follows your OS appearance setting.
        </div>
      </div>
    </div>
  );
}

