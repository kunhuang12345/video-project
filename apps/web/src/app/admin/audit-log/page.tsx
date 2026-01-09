import { Suspense } from "react";

import AuditLogClient from "./AuditLogClient";

export default function AuditLogPage() {
  return (
    <Suspense
      fallback={<div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />}
    >
      <AuditLogClient />
    </Suspense>
  );
}

