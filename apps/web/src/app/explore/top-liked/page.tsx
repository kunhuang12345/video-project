import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import TopLikedClient from "./TopLikedClient";

export default function TopLikedPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <TopLikedClient />
    </Suspense>
  );
}

