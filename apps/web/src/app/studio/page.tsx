import { Suspense } from "react";

import StudioClient from "./StudioClient";
import { ui } from "../_components/ui/uiClasses";

export default function StudioPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <StudioClient />
    </Suspense>
  );
}

