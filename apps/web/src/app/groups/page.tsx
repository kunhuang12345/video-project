import { Suspense } from "react";

import GroupsClient from "./GroupsClient";

export default function GroupsPage() {
  return (
    <Suspense
      fallback={
        <div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />
      }
    >
      <GroupsClient />
    </Suspense>
  );
}

