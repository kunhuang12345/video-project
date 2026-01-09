"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { cx, ui } from "./uiClasses";

export type ToastVariant = "success" | "error" | "info";

export type ToastInput = {
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
};

type Toast = {
  id: string;
  createdAt: number;
} & Required<Pick<ToastInput, "title">> &
  Omit<ToastInput, "variant" | "durationMs"> & {
    variant: ToastVariant;
    durationMs: number;
  };

type ToastApi = {
  toast: (input: ToastInput) => void;
  dismiss: (id: string) => void;
  dismissAll: () => void;
};

const ToastContext = createContext<ToastApi | null>(null);

const MAX_TOASTS = 3;
const DEFAULT_DURATION_MS = 4000;

function toastId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  }
}

function defaultDurationMs(variant: ToastVariant): number {
  if (variant === "error") return 5000;
  return DEFAULT_DURATION_MS;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const handle = timersRef.current.get(id);
    if (handle) window.clearTimeout(handle);
    timersRef.current.delete(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const dismissAll = useCallback(() => {
    for (const handle of timersRef.current.values()) {
      window.clearTimeout(handle);
    }
    timersRef.current.clear();
    setToasts([]);
  }, []);

  const toast = useCallback(
    (input: ToastInput) => {
      const variant: ToastVariant = input.variant ?? "info";
      const durationMs = input.durationMs ?? defaultDurationMs(variant);
      const id = toastId();
      const next: Toast = {
        id,
        createdAt: Date.now(),
        title: input.title,
        description: input.description,
        variant,
        durationMs,
      };

      setToasts((prev) => {
        const merged = [next, ...prev];
        const limited = merged.slice(0, MAX_TOASTS);
        const dropped = merged.slice(MAX_TOASTS);
        for (const t of dropped) {
          const handle = timersRef.current.get(t.id);
          if (handle) window.clearTimeout(handle);
          timersRef.current.delete(t.id);
        }
        return limited;
      });

      const handle = window.setTimeout(() => dismiss(id), durationMs);
      timersRef.current.set(id, handle);
    },
    [dismiss],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const handle of timers.values()) {
        window.clearTimeout(handle);
      }
      timers.clear();
    };
  }, []);

  const api: ToastApi = useMemo(() => ({ toast, dismiss, dismissAll }), [dismiss, dismissAll, toast]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

function toastStyles(variant: ToastVariant): string {
  if (variant === "success") return ui.banner.success;
  if (variant === "error") return ui.banner.error;
  return ui.banner.info;
}

function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-3 sm:left-auto sm:right-4 sm:translate-x-0"
      aria-label="Notifications"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cx(
            "pointer-events-auto shadow-lg",
            ui.banner.base,
            toastStyles(t.variant),
            "p-4",
          )}
          role={t.variant === "error" ? "alert" : "status"}
          aria-live={t.variant === "error" ? "assertive" : "polite"}
        >
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{t.title}</div>
              {t.description ? (
                <div className="mt-1 text-xs text-muted-foreground">{t.description}</div>
              ) : null}
            </div>
            <button
              type="button"
              className={cx(ui.button.base, ui.button.ghost, ui.button.xs)}
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss"
            >
              Close
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
