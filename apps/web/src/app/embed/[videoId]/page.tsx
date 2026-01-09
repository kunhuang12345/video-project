import { Suspense } from "react";

import EmbedClient from "./EmbedClient";

type EmbedPageProps = { params: Promise<{ videoId: string }> };

export default async function EmbedPage({ params }: EmbedPageProps) {
  const resolved = await params;
  return (
    <Suspense
      fallback={<div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />}
    >
      <EmbedClient videoId={resolved.videoId} />
    </Suspense>
  );
}

