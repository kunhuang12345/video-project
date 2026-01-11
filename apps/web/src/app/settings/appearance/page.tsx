import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import AppearanceClient from "./AppearanceClient";

export default function AppearanceSettingsPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <AppearanceClient />
    </Suspense>
  );
}

