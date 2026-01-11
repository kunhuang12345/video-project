import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import PlaylistsDirectoryClient from "./PlaylistsDirectoryClient";

export default function PlaylistsDirectoryPage() {
  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <PlaylistsDirectoryClient />
    </Suspense>
  );
}

