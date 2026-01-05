import { Suspense } from "react";

import RegisterClient from "./RegisterClient";

type RegisterPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string {
  if (!value) return "";
  return Array.isArray(value) ? value[0] ?? "" : value;
}

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const resolved = await searchParams;
  const nextPath = first(resolved?.next);

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md space-y-6">
          <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-72 animate-pulse rounded-2xl border border-border bg-muted" />
        </div>
      }
    >
      <RegisterClient nextPath={nextPath} />
    </Suspense>
  );
}

