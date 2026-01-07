"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import GroupCard from "@/app/_components/GroupCard";
import { cx, ui } from "@/app/_components/ui/uiClasses";
import { EmptyState, ErrorState } from "@/app/_components/ui/states";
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

  const [token, setToken] = useState<string | null>(() => getStoredAuthToken());

  const [query, setQuery] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);

  const [createName, setCreateName] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      router.replace(loginHref("/groups"));
      return;
    }
  }, [router, token]);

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
    setToken(null);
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
          setToken(null);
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

  if (!token) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted-foreground">
        Redirecting to Log in…
      </div>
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
          className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
        >
          Upload MP4
        </Link>
      </div>

      <form onSubmit={onCreate} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={createName}
          onChange={(e) => setCreateName(e.target.value)}
          placeholder="New group name…"
          className={ui.control.base}
        />
        <button
          type="submit"
          disabled={createBusy}
          className={cx(ui.button.base, ui.button.primary, ui.button.sm)}
        >
          {createBusy ? "Creating…" : "Create"}
        </button>
      </form>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter my groups…"
          className={cx(ui.control.base, "sm:max-w-sm")}
        />
        {notice ? (
          <div className="text-sm text-muted-foreground">{notice}</div>
        ) : null}
      </div>

      {error ? (
        <ErrorState title="Action failed" message={error} />
      ) : null}

      {list.loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl border border-border bg-muted"
            />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState title="Couldn’t load groups" message={list.error} />
      ) : list.items.length === 0 ? (
        <EmptyState
          title="No groups yet"
          description="Create your first group to start organizing videos."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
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
                className={cx(ui.button.base, ui.button.secondary, ui.button.md)}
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
