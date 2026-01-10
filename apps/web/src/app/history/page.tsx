import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import HistoryClient from "./HistoryClient";

export default function HistoryPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <HistoryClient />
    </Suspense>
  );
}

