import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import TagBundlesClient from "./TagBundlesClient";

export default async function TagBundlesPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <TagBundlesClient />
    </Suspense>
  );
}

