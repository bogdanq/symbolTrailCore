import path from "node:path";
import {
  countStoredFiles,
  openIndexRead,
  readFactsMap,
  readPublication,
  readStoredRepoState,
} from "../../src/sqlite/store.ts";
import type { SemanticInput } from "./fixture.ts";

export function readStored(input: SemanticInput) {
  const database = path.join(
    input.directory,
    ".SymbolTrail/db/semantic/index.sqlite",
  );

  const db = openIndexRead(database);

  try {
    return {
      publication: readPublication(db),
      files: countStoredFiles(db),
      facts: Object.fromEntries(
        input.roots.map((root) => [root.name, readFactsMap(db, root.name)]),
      ),
      configuration: Object.fromEntries(
        input.roots.map((root) => [
          root.name,
          readStoredRepoState(db, root.name)?.configuration,
        ]),
      ),
    };
  }

  finally {
    db.close();
  }
}

export type StoredSemantic = ReturnType<typeof readStored>;
