import type { FileGroup } from "@/api/search/types";
import { ExportRefs } from "@/shared/components/export-refs";
import { useSearchFileExports } from "../hooks/use-search-file-exports";
import { SearchUsageDrawer } from "./search-usage-drawer";

export function SearchFileExports({ group }: { group: FileGroup }) {
  const model = useSearchFileExports(group);

  return (
    <>
      <ExportRefs
        className="p-3"
        world={group.world}
        model={model.exports}
        onOpenRef={model.onOpenRef}
      />
      <SearchUsageDrawer model={model.drawer} feedback={model.feedback} />
    </>
  );
}
