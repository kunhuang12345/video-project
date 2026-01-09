import { redirect } from "next/navigation";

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
  const view = first(resolved?.view).trim().toLowerCase();
  const sort = first(resolved?.sort).trim().toLowerCase();

  const sp = new URLSearchParams();
  if (q) sp.set("q", q);
  if (view && view !== "videos") sp.set("view", view);
  if (sort && sort !== "new") sp.set("sort", sort);
  const qs = sp.toString();
  redirect(`/${qs ? `?${qs}` : ""}`);
}
