"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";

export default function UploadCompleteClient(props: { videoId: string }) {
  const { videoId } = props;
  const { toast } = useToast();
  const [copyBusy, setCopyBusy] = useState(false);

  const watchHref = useMemo(
    () => (videoId ? `/watch/${encodeURIComponent(videoId)}` : ""),
    [videoId],
  );

  const onCopy = useCallback(async () => {
    if (!watchHref) return;

    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}${watchHref}`
        : watchHref;

    try {
      setCopyBusy(true);
      await navigator.clipboard.writeText(url);
      toast({ variant: "success", title: "Link copied.", description: url });
    } catch {
      toast({
        variant: "error",
        title: "Copy failed.",
        description: "Your browser blocked clipboard access. You can copy the link from the address bar.",
      });
    } finally {
      setCopyBusy(false);
    }
  }, [toast, watchHref]);

  if (!videoId) {
    return (
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Upload complete</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            We couldn’t find a video to show here.
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Next steps</div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              href="/upload"
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Upload another
            </Link>
            <Link
              href="/"
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Back to Browse
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Upload complete</h1>
        <p className="text-sm text-muted-foreground">
          Your video is unlisted by default until an admin publishes it.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">What you can do now</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Watch it, share it, or manage group membership.
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              href={watchHref}
              className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
            >
              Watch video
            </Link>
            <button
              type="button"
              onClick={onCopy}
              disabled={copyBusy}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              {copyBusy ? "Copying…" : "Copy link"}
            </button>
            <Link
              href={`${watchHref}#groups`}
              className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
            >
              Manage groups
            </Link>
            <Link
              href="/upload"
              className={cx(ui.button.base, ui.button.ghost, ui.button.sm)}
            >
              Upload another
            </Link>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">Share link</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Anyone with the link can watch (unlisted).
          </div>
          <div className="mt-4">
            <div className="rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm">
              <span className="select-all break-all">{watchHref}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onCopy}
                disabled={copyBusy}
                className={cx(ui.button.base, ui.button.secondary, ui.button.sm)}
              >
                {copyBusy ? "Copying…" : "Copy link"}
              </button>
              <Link
                href="/groups"
                className={cx(ui.button.base, ui.button.ghost, ui.button.sm)}
              >
                My groups
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

