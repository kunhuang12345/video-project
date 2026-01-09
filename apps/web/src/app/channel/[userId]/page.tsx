import { Suspense } from "react";

import ChannelClient from "./ChannelClient";
import { ui } from "@/app/_components/ui/uiClasses";

type ChannelPageProps = {
  params: Promise<{ userId: string }>;
};

export default async function ChannelPage({ params }: ChannelPageProps) {
  const resolved = await params;
  const userId = resolved.userId;

  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <ChannelClient userId={userId} />
    </Suspense>
  );
}

