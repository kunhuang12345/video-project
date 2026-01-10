import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import WatchLaterClient from "./WatchLaterClient";

export default function WatchLaterPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <WatchLaterClient />
    </Suspense>
  );
}

