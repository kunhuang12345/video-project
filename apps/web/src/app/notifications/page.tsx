import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import NotificationsClient from "./NotificationsClient";

export default function NotificationsPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <NotificationsClient />
    </Suspense>
  );
}

