import HomeSearchClient from "./HomeSearchClient";
import { Suspense } from "react";
import { ui } from "./_components/ui/uiClasses";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className={`h-44 ${ui.skeleton}`} />
      }
    >
      <HomeSearchClient />
    </Suspense>
  );
}
