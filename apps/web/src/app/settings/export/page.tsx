import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import ExportDataClient from "./ExportDataClient";

export default function ExportDataPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <ExportDataClient />
    </Suspense>
  );
}

