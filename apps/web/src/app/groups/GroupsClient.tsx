"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import GroupCard from "@/app/_components/GroupCard";
import { apiPath } from "@/lib/apiBasePath";
import { extractGroupItems, type GroupListItem } from "@/lib/groupModels";
import { useHybridList } from "@/lib/hybridList";
import { bearerToken, clearStoredAuthToken, getStoredAuthToken } from "@/lib/uploadAuth";

function loginHref(next: string): string {
  const params = new URLSearchParams();
  params.set("next", next);
  return `/login?${params.toString()}`;
}

export default function GroupsClient() {
  const router = useRouter();

  const [token, setToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [query, setQuery] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);

  const [createName, setCreateName] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stored = getStoredAuthToken();
    if (!stored) {
      router.replace(loginHref("/groups"));
      setAuthChecked(true);
      return;
    }
    setToken(stored);
    setAuthChecked(true);
  }, [router]);

  const authHeader = useMemo(
    () => (token ? bearerToken(token) : null),
    [token],
  );

  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    return params.toString();
  }, [query]);

  const listHeaders = useMemo(
    () => (authHeader ? { Authorization: authHeader } : undefined),
    [authHeader],
  );

  const onUnauthorized = useCallback(() => {
    clearStoredAuthToken();
    router.replace(loginHref("/groups"));
  }, [router]);

  const list = useHybridList<GroupListItem>({
    enabled: Boolean(authHeader),
    key: `me-groups:${reloadNonce}:${baseQuery}`,
    endpoint: "/v1/me/groups",
    baseQuery,
    pageSize: 24,
    maxLimit: 100,
    headers: listHeaders,
    onUnauthorized,
    extractItems: extractGroupItems,
  });

  const onCreate = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!authHeader) return;

      const name = createName.trim();
      if (!name) {
        setError("Group name is required.");
        return;
      }

      setCreateBusy(true);
      setError(null);
      setNotice(null);
      try {
        const res = await fetch(apiPath("/v1/me/groups"), {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ name }),
        });
        if (res.status === 401) {
          clearStoredAuthToken();
          router.replace(loginHref("/groups"));
          return;
        }
        if (!res.ok) {
          throw new Error(`Create failed: ${res.status}`);
        }
        setCreateName("");
        setNotice("Group created.");
        setReloadNonce((n) => n + 1);
      } catch (e2) {
        setError((e2 as Error).message || "Failed to create group");
      } finally {
        setCreateBusy(false);
      }
    },
    [authHeader, createName, router],
  );

  if (!authChecked) {
    return (
      <div className="h-44 animate-pulse rounded-2xl border border-border bg-muted" />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">My groups</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Create groups, then add videos from a group page. Public users only
            see published videos.
          </p>
        </div>
        <Link
          href="/upload"
          className="inline-flex items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Upload MP4
        </Link>
      </div>

      <form onSubmit={onCreate} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={createName}
          onChange={(e) => setCreateName(e.target.value)}
          placeholder="New group name…"
          className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <button
          type="submit"
          disabled={createBusy}
          className="shrink-0 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          {createBusy ? "Creating…" : "Create"}
        </button>
      </form>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter my groups…"
          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-sm"
        />
        {notice ? (
          <div className="text-sm text-muted-foreground">{notice}</div>
        ) : null}
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
          <div className="text-sm font-medium">Action failed</div>
          <div className="mt-1 text-sm text-muted-foreground">{error}</div>
        </div>
      ) : null}

      {list.loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl border border-border bg-muted"
            />
          ))}
        </div>
      ) : list.error ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-foreground">
          <div className="text-sm font-medium">Couldn’t load groups</div>
          <div className="mt-1 text-sm text-muted-foreground">{list.error}</div>
        </div>
      ) : list.items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <div className="text-sm font-medium">No groups yet</div>
          <div className="mt-1 text-sm text-muted-foreground">
            Create your first group to start organizing videos.
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.items.map((g) => (
              <GroupCard
                key={g.groupId}
                group={g}
                href={`/groups/${encodeURIComponent(g.groupId)}`}
              />
            ))}
          </div>

          {list.hasMore ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={list.loadMore}
                disabled={list.loadingMore}
                className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                {list.loadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
