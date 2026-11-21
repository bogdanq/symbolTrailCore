import type { Project } from "../../../ts-runtime/sync.ts";
import type { SourceLines } from "../../../source-lines.ts";
import type { WriteSites } from "../write-sites.ts";
import type { TscWorld } from "../world.ts";

export type TscSession = {
  project: Project;
  writeSites?: WriteSites;
  projectForFile?: (abs: string) => Project;
  absToId: Map<string, string>;
  sources: Pick<ReadonlyMap<string, string>, "get">;
  sourceLines: Map<string, SourceLines>;
  world?: TscWorld;
  close: () => void;
  checkHealth?: () => void;
};
