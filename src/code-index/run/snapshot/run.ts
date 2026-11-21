/** Выбор стратегии снимка: без изменений, Git-дельта или полный обход. */
import { resolutionInputs } from "../../file-graph/watch.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildDelta } from "./delta.ts";
import { quietWork } from "./quiet.ts";
import { loadStored } from "./stored.ts";
import { buildWalk } from "./walk.ts";
import type { SnapshotInput, SnapshotWork } from "./work.ts";

export { preparsedOf } from "./work.ts";

export type { SnapshotWork } from "./work.ts";

function prepareSnapshot(input: SnapshotInput) {
  const configuration = resolutionInputs(
    input.path,
    input.alias,
    input.sourceRoot,
    input.exposes,
    input.federationName,
  );

  const pack = createJavascriptPack(input.path);

  const stored = loadStored(input, pack.extensions);

  return { configuration, pack, stored };
}

export async function buildSnapshotWork(
  input: SnapshotInput,
): Promise<SnapshotWork> {
  const { configuration, pack, stored } = prepareSnapshot(input);
  const change = stored?.change ?? { kind: "walk" };

  if (change.kind === "quiet") {
    return { ...quietWork(input, change.fileIds), configuration };
  }

  const work =
    change.kind === "delta"
      ? await buildDelta(
          input,
          pack,
          change,
        )
      : await buildWalk(
          input,
          pack,
          change,
          stored,
        );

  return { ...work, configuration };
}
