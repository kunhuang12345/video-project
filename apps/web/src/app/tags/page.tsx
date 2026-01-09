import { Suspense } from "react";

import TagsClient from "./TagsClient";
import { ui } from "@/app/_components/ui/uiClasses";

export default function TagsPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <TagsClient />
    </Suspense>
  );
}

