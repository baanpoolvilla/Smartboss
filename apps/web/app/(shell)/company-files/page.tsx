import { AppScaffold } from "@/components/module/app-scaffold";
import { requireOrg } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";
import { FileBrowser } from "@/modules/company-files/components/file-browser";
import { AllFilesList } from "@/modules/company-files/components/all-files-list";
import { StorageBar } from "@/modules/company-files/components/storage-bar";
import { getAreaTx } from "@/lib/area-tx/server";
import { Suspense } from "react";
import { MeaningResults } from "@/modules/company-files/components/meaning-results";
import { meaningSearchOn } from "@/modules/company-files/lib/meaning-rules";

export const dynamic = "force-dynamic";

export default async function CompanyFilesPage({
  searchParams,
}: {
  searchParams: Promise<{ folder?: string; q?: string }>;
}) {
  const tx = await getAreaTx("files-page");
  const { folder, q } = await searchParams;
  const query = (q ?? "").trim();
  const folderId = folder ?? null;
  const session = await requireOrg();
  const { folders, files, path, roomFolders, allFiles, nameRows, searchResults, canSeeStorage } = await readData("cf.home", { folder, q });
  const uploaderNames = Object.fromEntries(nameRows.map((u) => [u.id, u.name]));

  return (
    <AppScaffold title={tx.raw("k11")} width="max-w-none">
      <div className="flex flex-col gap-6">
        {folderId === null && (
          <StorageBar
            orgId={session.orgId}
            detailHref={canSeeStorage ? "/company-files/storage" : null}
          />
        )}
        <form action="/company-files" method="get" className="flex items-center gap-2">
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder={tx.raw("k12")}
            className="h-10 flex-1 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm"
          />
          <button type="submit" className="h-10 rounded-(--radius) bg-(--brand-green,#16a34a) px-4 text-sm font-medium text-white">{tx.raw("k13")}</button>
        </form>

        {searchResults !== null && (
          <div>
            <p className="text-sm font-semibold mb-2">{tx.raw("k14")}{query}” ({searchResults.length}{searchResults.length >= 100 ? "+" : ""})
            </p>
            <AllFilesList files={searchResults} />
          </div>
        )}
        {query && meaningSearchOn() && (
          <Suspense key={query} fallback={null}>
            <MeaningResults q={query} shown={(searchResults ?? []).map((f) => `/company-files/file/${f.id}`)} />
          </Suspense>
        )}
        {allFiles && (
          <div>
            <p className="text-sm font-semibold mb-2">{tx.raw("k15")}</p>
            <p className="text-xs text-(--ink-soft) mb-3">{tx.raw("k16")}</p>
            <AllFilesList files={allFiles} />
          </div>
        )}

        {folderId === null && (
          <div>
            <p className="text-sm font-semibold mb-2">{tx.raw("k17")}</p>
            <FileBrowser
              currentFolderId={folderId}
              path={path}
              folders={folders}
              files={files}
              roomFolders={roomFolders}
              uploaderNames={uploaderNames}
            />
          </div>
        )}
        {folderId !== null && (
          <FileBrowser currentFolderId={folderId} path={path} folders={folders} files={files} uploaderNames={uploaderNames} />
        )}
      </div>
    </AppScaffold>
  );
}
