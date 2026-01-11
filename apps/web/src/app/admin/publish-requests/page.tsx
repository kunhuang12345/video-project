import { Suspense } from "react";

import PublishRequestsClient from "./PublishRequestsClient";

export default function PublishRequestsPage() {
  return (
    <Suspense
      fallback={<div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />}
    >
      <PublishRequestsClient />
    </Suspense>
  );
}

