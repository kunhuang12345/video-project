import WatchClient from "./WatchClient";

type WatchPageProps = {
  params: Promise<{ videoId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string {
  if (!value) return "";
  return Array.isArray(value) ? value[0] ?? "" : value;
}

export default async function WatchPage({
  params,
  searchParams,
}: WatchPageProps) {
  const { videoId } = await params;
  const resolved = await searchParams;
  const groupId = first(resolved?.groupId);
  return <WatchClient videoId={videoId} groupId={groupId} />;
}
