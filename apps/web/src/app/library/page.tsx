import LibraryClient from "./LibraryClient";
import { Suspense } from "react";
import { ui } from "../_components/ui/uiClasses";

export default function LibraryPage() {
  return (
    <Suspense
      fallback={
        <div className={`h-44 ${ui.skeleton}`} />
      }
    >
      <LibraryClient />
    </Suspense>
  );
}
