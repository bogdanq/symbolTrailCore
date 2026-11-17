/** Чтение сохранённого синтаксиса и разбор изменившихся файлов. */
import * as path from "path";
import type { Node } from "../../file-graph/types.ts";
import type { createJavascriptPack } from "../../lang/index.ts";
import {
  openIndexRead,
  readFactsMap,
  readParsedFiles,
  readStoredRepoState,
} from "../../../sqlite/store.ts";
import { parseFiles, type ParsedFile } from "../parse/parse-pool.ts";
import type { FileGraphContext } from "../../file-graph/context.ts";
import { invalidateDependents } from "./dependents.ts";
import { skeletonMap, type IndexDelta } from "./changes.ts";
import type { SnapshotInput } from "./work.ts";
import { wireDeltaGraph } from "./delta-graph.ts";

export async function prepareDeltaInput(
  input: SnapshotInput,
  pack: ReturnType<typeof createJavascriptPack>,
  change: IndexDelta,
) {
  const fileMap = skeletonMap(input.path, change.fileIds);

  const parseIds = change.parse.filter((id) => fileMap[id]);

  const parseNodes = parseIds.flatMap((id) => {
    const file = fileMap[id];

    return file ? [file] : [];
  });

  input.onParse?.(0, parseNodes.length);
  let parseMs = 0;
  const stored = readStoredFacts(input);
  const parsed = stored?.syntax ?? new Map<string, ParsedFile>();

  for (const id of parsed.keys()) {
    if (!fileMap[id]) {
      parsed.delete(id);
    }
  }

  if (parseNodes.length > 0) {
    const parseStart = performance.now();
    const rows = await parseFiles(parseNodes, input.onParse);

    parseMs = performance.now() - parseStart;

    for (const [id, row] of rows) parsed.set(id, row);
  }

  const context: FileGraphContext = { parsed };

  wireDeltaGraph(
    input.path,
    pack,
    fileMap,
    parsed,
    context,
  );

  updateDeltaPlan(
    input,
    change,
    fileMap,
    parsed,
  );

  return { fileMap, parsed, context, parseMs, seed: stored?.factsMap ?? {} };
}

function updateDeltaPlan(
  input: SnapshotInput,
  change: IndexDelta,
  fileMap: Record<string, Node>,
  parsed: Map<string, ParsedFile>,
): void {
  if (input.dbPath) {
    const db = openIndexRead(path.resolve(input.dbPath));

    try {
      const prev = readStoredRepoState(db, input.name);

      if (prev) {
        change.plan = invalidateDependents(
          db,
          input.name,
          prev,
          change.fileIds,
          change.plan,
          fileMap,
          parsed,
        );
      }
    }

    finally {
      db.close();
    }
  }
}

function readStoredFacts(input: SnapshotInput) {
  if (!input.dbPath) return undefined;

  const db = openIndexRead(path.resolve(input.dbPath));

  try {
    return {
      factsMap: readFactsMap(db, input.name),
      syntax: readParsedFiles(
        db,
        input.name,
        { metadataOnly: true },
      ),
    };
  }

  finally {
    db.close();
  }
}
