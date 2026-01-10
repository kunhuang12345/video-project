import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import TagBundlesAdminClient from "./TagBundlesAdminClient";

export default async function AdminTagBundlesPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <TagBundlesAdminClient />
    </Suspense>
  );
}

