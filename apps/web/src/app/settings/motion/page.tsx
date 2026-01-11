import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import MotionClient from "./MotionClient";

export default function MotionSettingsPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <MotionClient />
    </Suspense>
  );
}

