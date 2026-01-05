const DEFAULT_API_BASE_PATH = "/api";

function normalizeBasePath(value: string): string {
  const withLeadingSlash = value.startsWith("/") ? value : `/${value}`;
  return withLeadingSlash.replace(/\/+$/, "");
}

export const API_BASE_PATH = normalizeBasePath(
  process.env.NEXT_PUBLIC_API_BASE_PATH ?? DEFAULT_API_BASE_PATH,
);

export function apiPath(path: string): string {
  if (!path) return API_BASE_PATH;
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_PATH}${suffix}`;
}

