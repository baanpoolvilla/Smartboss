import { notFound } from "next/navigation";
import { readData } from "@/lib/data-api/read";
import { AppScaffold } from "@/components/module/app-scaffold";
import { FileDetail } from "@/modules/company-files/components/file-detail";

export const dynamic = "force-dynamic";

export default async function CompanyFileDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const _data = await readData("cf.file", { id });
  if ("notFound" in _data) notFound();
  const { file, versions, shareLinks, uploaders, movableFolders, activity } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;
  const uploaderNames = Object.fromEntries(uploaders.map((u) => [u.id, u.name]));

  return (
    <AppScaffold title={file.name} width="max-w-none" backHref={file.folderId ? `/company-files?folder=${file.folderId}` : "/company-files"}>
      <FileDetail file={file} versions={versions} shareLinks={shareLinks} uploaderNames={uploaderNames} movableFolders={movableFolders} activity={activity} />
    </AppScaffold>
  );
}
