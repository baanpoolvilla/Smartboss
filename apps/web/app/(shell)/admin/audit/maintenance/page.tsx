import { LogPage } from "@/modules/admin/components/log-page";

export const dynamic = "force-dynamic";

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <LogPage section="maintenance" searchParams={searchParams} />;
}
