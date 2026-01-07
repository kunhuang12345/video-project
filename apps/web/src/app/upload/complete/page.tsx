import { Suspense } from "react";

import UploadCompleteClient from "./UploadCompleteClient";

type UploadCompletePageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string {
  if (!value) return "";
  return Array.isArray(value) ? value[0] ?? "" : value;
}

export default async function UploadCompletePage({ searchParams }: UploadCompletePageProps) {
  const resolved = await searchParams;
  const videoId = first(resolved?.videoId);

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
          <div className="h-8 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-60 animate-pulse rounded-2xl border border-border bg-muted" />
        </div>
      }
    >
      <UploadCompleteClient videoId={videoId} />
    </Suspense>
  );
}

