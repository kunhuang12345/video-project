import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import PushSettingsClient from "./PushSettingsClient";

export default function PushSettingsPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <PushSettingsClient />
    </Suspense>
  );
}

