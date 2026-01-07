export function cx(
  ...parts: Array<string | false | null | undefined>
): string {
  return parts.filter(Boolean).join(" ");
}

export const ui = {
  button: {
    base: cx(
      "inline-flex items-center justify-center gap-2 rounded-xl",
      "text-sm font-medium transition",
      "cursor-pointer",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      "disabled:cursor-not-allowed disabled:opacity-50",
    ),
    primary: cx(
      "bg-accent text-accent-foreground",
      "hover:bg-accent/90 active:bg-accent/85",
    ),
    secondary: cx(
      "border border-border bg-surface text-foreground",
      "hover:bg-surface-2 active:bg-surface-2/80",
    ),
    ghost: cx(
      "text-muted-foreground",
      "hover:bg-surface hover:text-foreground active:bg-surface-2",
    ),
    destructive: cx(
      "bg-red-600 text-white",
      "hover:bg-red-500 active:bg-red-600/90",
    ),
    sm: "px-3 py-2",
    md: "px-4 py-2",
    xs: "px-3 py-2 text-xs",
    icon: "size-10 p-0",
  },
  control: {
    base: cx(
      "w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground",
      "placeholder:text-muted-foreground/70",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      "disabled:cursor-not-allowed disabled:opacity-50",
    ),
    checkbox: cx("size-4 cursor-pointer rounded border border-border bg-surface-2"),
  },
  banner: {
    base: cx("rounded-2xl border p-4 text-sm text-foreground"),
    info: cx("border-border bg-surface"),
    success: cx("border-emerald-500/30 bg-emerald-500/10"),
    error: cx("border-red-500/30 bg-red-500/10"),
  },
  skeleton: cx("animate-pulse rounded-2xl border border-border bg-muted"),
} as const;
