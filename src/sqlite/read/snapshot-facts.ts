/** Факты снимка и дедупликация библиотечных карточек. */
import {
  libCardKey,
  bindLibCards,
  type FactsMap,
  type LibCard,
} from "../../code-index/fact-graph";
import type { IndexDb } from "../open";
import { createFactDecoder } from "./fact-libraries";
import { readSnapshotFactBatches } from "./snapshot-facts/rows";

function rememberLib(
  card: LibCard,
  libs: LibCard[],
  seen: Map<string, number>,
): number {
  const key = libCardKey(card);
  let index = seen.get(key);

  if (index == null) {
    index = libs.length;
    seen.set(key, index);
    libs.push(card);
  }

  return index;
}

export function readFacts(
  db: IndexDb,
  repoName: string,
  skipFiles?: readonly string[],
  declarationsOnly = false,
  files?: readonly string[],
): { factsMap: FactsMap; libs: LibCard[] } {
  const factsMap: FactsMap = {};
  const libs: LibCard[] = [];
  const seenLib = new Map<string, number>();

  const remember = (_repo: string, card: LibCard) =>
    rememberLib(
      card,
      libs,
      seenLib,
    );

  for (const rows of readSnapshotFactBatches(
    db,
    repoName,
    skipFiles,
    declarationsOnly,
    files,
  )) {
    const decode = createFactDecoder(
      db,
      rows,
      remember,
    );

    for (const row of rows) {
      const bucket = factsMap[row.file] ?? { facts: [] };
      bucket.facts.push(decode(row));
      factsMap[row.file] = bucket;
    }
  }

  bindLibCards(factsMap, libs);

  return { factsMap, libs };
}
