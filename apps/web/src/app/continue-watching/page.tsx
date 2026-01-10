import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import ContinueWatchingClient from "./ContinueWatchingClient";

export default function ContinueWatchingPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <ContinueWatchingClient />
    </Suspense>
  );
}

