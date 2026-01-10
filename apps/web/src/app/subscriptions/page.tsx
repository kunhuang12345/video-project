import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import SubscriptionsClient from "./SubscriptionsClient";

export default function SubscriptionsPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <SubscriptionsClient />
    </Suspense>
  );
}

