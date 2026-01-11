import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import ExploreClient from "./ExploreClient";

export default function ExplorePage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <ExploreClient />
    </Suspense>
  );
}

