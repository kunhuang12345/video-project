import { Suspense } from "react";

import QueueClient from "./QueueClient";
import { ui } from "../_components/ui/uiClasses";

export default function QueuePage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <QueueClient />
    </Suspense>
  );
}

