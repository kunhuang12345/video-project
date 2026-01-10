import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import PlaylistClient from "./PlaylistClient";

type PlaylistPageProps = {
  params: Promise<{ groupId: string }>;
};

export default async function PlaylistPage({ params }: PlaylistPageProps) {
  const resolved = await params;
  const groupId = resolved.groupId;

  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <PlaylistClient groupId={groupId} />
    </Suspense>
  );
}
