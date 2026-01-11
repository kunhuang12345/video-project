import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import SettingsClient from "./SettingsClient";

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <SettingsClient />
    </Suspense>
  );
}

