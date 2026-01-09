import { Suspense } from "react";

import TagClient from "./TagClient";
import { ui } from "@/app/_components/ui/uiClasses";

type TagPageProps = {
  params: Promise<{ tag: string }>;
};

export default async function TagPage({ params }: TagPageProps) {
  const resolved = await params;
  const tag = resolved.tag;

  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <TagClient tag={tag} />
    </Suspense>
  );
}

