import { Suspense } from "react";

import LoginClient from "./LoginClient";

type LoginPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string {
  if (!value) return "";
  return Array.isArray(value) ? value[0] ?? "" : value;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const resolved = await searchParams;
  const nextPath = first(resolved?.next);

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md space-y-6">
          <div className="h-8 w-40 animate-pulse rounded-lg bg-muted" />
          <div className="h-64 animate-pulse rounded-2xl border border-border bg-muted" />
        </div>
      }
    >
      <LoginClient nextPath={nextPath} />
    </Suspense>
  );
}
