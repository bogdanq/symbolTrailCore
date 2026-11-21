/** Планирование пакетов по соединениям и публикация кэша после успешного чтения. */
import type { Fact } from "../../../code-index/fact-graph";
import { sqlDeclarations, type IndexDb } from "../../../sqlite/store";
import type { GraphData, QuerySource } from "../../types";
import { addressGraphReader, type DeclarationAddress } from "../addresses";
import { declarationReads } from "../read-context";

type GraphBatch = {
  repo: string;
  addresses: Map<string, DeclarationAddress>;
  cache: Map<string, Fact | undefined>;
};

function declarationBatches(
  src: QuerySource,
  targets: readonly DeclarationAddress[],
): Map<IndexDb, Map<GraphData, GraphBatch>> {
  const graphOf = addressGraphReader(src);
  const pending = new Map<IndexDb, Map<GraphData, GraphBatch>>();

  for (const target of targets) {
    const graph = graphOf(target);

    if (!graph?.sql) continue;

    const cache = declarationReads(graph);
    const key = JSON.stringify([target.file, target.symbol]);

    if (!cache || cache.has(key)) continue;

    let graphs = pending.get(graph.sql.db);

    if (!graphs) {
      graphs = new Map();
      pending.set(graph.sql.db, graphs);
    }

    let batch = graphs.get(graph);

    if (!batch) {
      batch = { repo: graph.sql.repo, addresses: new Map(), cache };
      graphs.set(graph, batch);
    }

    batch.addresses.set(key, target);
  }

  return pending;
}

function hydrateDeclarations(
  db: IndexDb,
  batches: ReadonlyMap<GraphData, GraphBatch>,
): void {
  const targets: { repo: string; file: string; symbol: string }[] = [];

  for (const batch of batches.values()) {
    for (const target of batch.addresses.values()) {
      targets.push({ ...target, repo: batch.repo });
    }
  }

  const found = new Map<string, Fact>();

  for (const row of sqlDeclarations(db, targets)) {
    const key = JSON.stringify([row.repo, row.file, row.fact.symbol]);

    // Точечный SQL выбирает первое объявление с этим адресом.
    if (!found.has(key)) found.set(key, row.fact);
  }

  // Промахи сохраняются только после успешного чтения всего пакета.
  for (const batch of batches.values()) {
    for (const [key, target] of batch.addresses) {
      batch.cache.set(
        key,
        found.get(JSON.stringify([batch.repo, target.file, target.symbol])),
      );
    }
  }
}

export function prefetchDeclarations(
  src: QuerySource,
  targets: readonly DeclarationAddress[],
): void {
  for (const [db, graphs] of declarationBatches(src, targets)) {
    hydrateDeclarations(db, graphs);
  }
}
