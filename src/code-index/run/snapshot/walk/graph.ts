import type { LanguagePack } from "../../../lang/types.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { parseFiles } from "../../parse/parse-pool.ts";
import type { SnapshotInput } from "../work.ts";

export async function parseWalkGraph(
  input: SnapshotInput,
  pack: LanguagePack,
  nodes: Parameters<typeof parseFiles>[0],
) {
  const start = performance.now();
  const initialParsed = await parseFiles(nodes, input.onParse);
  const parseMs = performance.now() - start;

  const graph = buildFileGraph(
    input.path,
    pack,
    { parsed: initialParsed, exclude: input.exclude },
  );

  return { ...graph, parseMs };
}

export type WalkGraph = Awaited<ReturnType<typeof parseWalkGraph>>;
