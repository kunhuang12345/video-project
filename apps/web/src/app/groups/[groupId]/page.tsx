import { Suspense } from "react";

import GroupDetailClient from "./GroupDetailClient";

type GroupPageProps = {
  params: Promise<{ groupId: string }>;
};

export default async function GroupPage({ params }: GroupPageProps) {
  const resolved = await params;
  const groupId = resolved.groupId;

  return (
    <Suspense
      fallback={
        <div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />
      }
    >
      <GroupDetailClient groupId={groupId} />
    </Suspense>
  );
}

