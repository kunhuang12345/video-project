import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import PlaybackDefaultsClient from "./PlaybackDefaultsClient";

export default function PlaybackDefaultsPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <PlaybackDefaultsClient />
    </Suspense>
  );
}

