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
  redirect(`/${q ? `?q=${encodeURIComponent(q)}` : ""}`);
}
