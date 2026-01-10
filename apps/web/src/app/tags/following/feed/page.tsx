import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import FollowedTagsFeedClient from "./FollowedTagsFeedClient";

export default function FollowedTagsFeedPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <FollowedTagsFeedClient />
    </Suspense>
  );
}

