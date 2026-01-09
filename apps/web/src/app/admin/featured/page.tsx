import { Suspense } from "react";

import FeaturedClient from "./FeaturedClient";

export default function AdminFeaturedPage() {
  return (
    <Suspense
      fallback={<div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />}
    >
      <FeaturedClient />
    </Suspense>
  );
}

