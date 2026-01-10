import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import LikedClient from "./LikedClient";

export default function LikedPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <LikedClient />
    </Suspense>
  );
}

