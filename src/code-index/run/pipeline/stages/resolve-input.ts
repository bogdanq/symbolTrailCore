/** Подготовка синтаксиса, конуса разрешения и сохранённых фактов для TS-стадии. */
import * as fs from "node:fs";
import type { PreparsedFile } from "../../../fact-graph/builder/build.ts";
import type {
  RepoIndex,
  RootSnapshot,
} from "../../../file-graph/repo/repo-index.ts";
import { preparsedOf } from "../../snapshot/run.ts";
import { loadResolveContext } from "./resolve-context.ts";

function resolveFileIds(
  index: RepoIndex,
  snapshot: RootSnapshot,
): ReadonlySet<string> {
  if (index.quiet[snapshot.name]) return new Set();

  const plan = index.plans[snapshot.name];

  if (!plan) return new Set(Object.keys(snapshot.fileMap));

  const ids = new Set(plan.files);

  for (const id of plan.resolve ?? []) ids.add(id);

  return ids;
}

export function prepareResolveInputs(
  index: RepoIndex,
  dbPath: string,
  rebuild: boolean,
) {
  const preparsed: Record<
    string,
    Map<string, PreparsedFile>
  > = Object.fromEntries(
    Object.entries(index.parsed).map(([name, parsed]) => [
      name,
      preparsedOf(parsed),
    ]),
  );

  const resolveOnly: Record<string, ReadonlySet<string>> = Object.fromEntries(
    index.snapshots.map((snapshot) => [
      snapshot.name,
      resolveFileIds(index, snapshot),
    ]),
  );

  const context =
    !rebuild && fs.existsSync(dbPath)
      ? loadResolveContext(
          index,
          resolveOnly,
          dbPath,
        )
      : undefined;

  return { preparsed, resolveOnly, context };
}
