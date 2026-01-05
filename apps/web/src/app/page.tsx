import HomeSearchClient from "./HomeSearchClient";
import { Suspense } from "react";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />
      }
    >
      <HomeSearchClient />
    </Suspense>
  );
}
