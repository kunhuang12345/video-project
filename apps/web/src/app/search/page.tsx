import { Suspense } from "react";

import { ui } from "@/app/_components/ui/uiClasses";
import SearchClient from "./SearchClient";

type SearchPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string {
  if (!value) return "";
  return Array.isArray(value) ? value[0] ?? "" : value;
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const resolved = await searchParams;
  const q = first(resolved?.q).trim();
  const unwatched = first(resolved?.unwatched) === "1";

  return (
    <Suspense fallback={<div className={`h-44 ${ui.skeleton}`} />}>
      <SearchClient initialQuery={q} initialUnwatched={unwatched} />
    </Suspense>
  );
}
