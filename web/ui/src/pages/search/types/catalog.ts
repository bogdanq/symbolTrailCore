import type { UseQueryResult } from "@tanstack/react-query";
import type { RepoSlice } from "@/api/repos/types";
import type { WorldCatalogRow } from "@/api/worlds/types";

export type WorldSectionProps = {
  world: WorldCatalogRow;
  repos: UseQueryResult<RepoSlice[], Error> | undefined;
};
