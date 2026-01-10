import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import NewReleasesClient from "./NewReleasesClient";

export default async function NewReleasesPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <NewReleasesClient />
    </Suspense>
  );
}

