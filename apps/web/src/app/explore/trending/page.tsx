import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import TrendingClient from "./TrendingClient";

export default function TrendingPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <TrendingClient />
    </Suspense>
  );
}

