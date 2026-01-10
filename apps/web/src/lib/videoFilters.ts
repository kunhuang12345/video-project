import { parseVideoSort, sortToParam, type VideoSort } from "@/lib/p5Discoverability";

export type DurationFilter = "" | "short" | "medium" | "long";
export type UploadedFilter = "" | "today" | "week" | "month" | "year";

export function parseDurationFilter(value: string | null | undefined): DurationFilter {
  const raw = (value ?? "").trim().toLowerCase();
  if (raw === "short" || raw === "medium" || raw === "long") return raw;
  return "";
}

export function parseUploadedFilter(value: string | null | undefined): UploadedFilter {
  const raw = (value ?? "").trim().toLowerCase();
  if (raw === "today" || raw === "week" || raw === "month" || raw === "year") return raw;
  return "";
}

export function parseUnwatchedFilter(value: string | null | undefined): boolean {
  return (value ?? "").trim() === "1";
}

export function buildVideoFiltersQueryString(params: {
  q?: string | null;
  sort?: VideoSort | null;
  duration?: DurationFilter | null;
  uploaded?: UploadedFilter | null;
  unwatched?: boolean | null;
}): string {
  const sp = new URLSearchParams();

  const q = (params.q ?? "").trim();
  if (q) sp.set("q", q);

  const sortParam = params.sort ? sortToParam(params.sort) : null;
  if (sortParam) sp.set("sort", sortParam);

  const duration = params.duration ?? "";
  if (duration) sp.set("duration", duration);

  const uploaded = params.uploaded ?? "";
  if (uploaded) sp.set("uploaded", uploaded);

  if (params.unwatched) sp.set("unwatched", "1");

  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export function buildVideoFiltersBaseQuery(params: {
  q?: string;
  sort?: VideoSort;
  duration?: DurationFilter;
  uploaded?: UploadedFilter;
  unwatched?: boolean;
}): string {
  const sp = new URLSearchParams();

  const q = (params.q ?? "").trim();
  if (q) sp.set("q", q);

  const sortParam = params.sort ? sortToParam(params.sort) : null;
  if (sortParam) sp.set("sort", sortParam);

  if (params.duration) sp.set("duration", params.duration);
  if (params.uploaded) sp.set("uploaded", params.uploaded);

  if (params.unwatched) sp.set("unwatched", "1");

  return sp.toString();
}

export function parseVideoFiltersFromSearchParams(searchParams: URLSearchParams): {
  q: string;
  sort: VideoSort;
  duration: DurationFilter;
  uploaded: UploadedFilter;
  unwatched: boolean;
} {
  return {
    q: (searchParams.get("q") ?? "").trim(),
    sort: parseVideoSort(searchParams.get("sort")),
    duration: parseDurationFilter(searchParams.get("duration")),
    uploaded: parseUploadedFilter(searchParams.get("uploaded")),
    unwatched: parseUnwatchedFilter(searchParams.get("unwatched")),
  };
}

