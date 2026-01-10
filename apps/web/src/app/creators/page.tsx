import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import CreatorsClient from "./CreatorsClient";

export default function CreatorsPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <CreatorsClient />
    </Suspense>
  );
}

