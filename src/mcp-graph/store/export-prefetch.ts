/** Пакетная гидратация точных экспортов с изоляцией соединений и кэшей. */
import type { Fact } from "../../code-index/fact-graph";
import { sqlFileDeclarations, type IndexDb } from "../../sqlite/store";
import type { QuerySource } from "../types";
import { addressGraphReader, type FileAddress } from "./addresses";
import { fileReads } from "./read-context";

type FileBatch = {
  repo: string;
  file: string;
  cache: Map<string, Fact[]>;
};

/** Пакет учитывает только файлы с точными экспортными позициями. */
export function prefetchExportDeclarations(
  src: QuerySource,
  targets: readonly FileAddress[],
): void {
  const graphOf = addressGraphReader(src);
  const pending = new Map<IndexDb, Map<string, FileBatch>>();

  for (const target of targets) {
    const graph = graphOf(target);

    if (!graph?.sql) continue;

    const cache = fileReads(graph, "declFiles");

    if (!cache || cache.has(target.file)) continue;

    const exports = graph.fileMap[target.file]?.exports ?? {};

    if (!Object.values(exports).some((site) => site.offset != null)) continue;

    const facts = fileReads(graph, "files")?.get(target.file);

    if (facts) {
      cache.set(
        target.file,
        facts.filter((fact) => fact.role === "decl"),
      );

      continue;
    }

    let batch = pending.get(graph.sql.db);

    if (!batch) {
      batch = new Map();
      pending.set(graph.sql.db, batch);
    }

    batch.set(JSON.stringify([graph.sql.repo, target.file]), {
      repo: graph.sql.repo,
      file: target.file,
      cache,
    });
  }

  for (const [db, batch] of pending) {
    const found = new Map<string, Fact[]>();

    const rows = sqlFileDeclarations(
      db,
      [...batch.values()].map(({ repo, file }) => ({ repo, file })),
    );

    for (const row of rows) {
      const key = JSON.stringify([row.repo, row.file]);
      const facts = found.get(key) ?? [];

      facts.push(row.fact);
      found.set(key, facts);
    }

    // Промахи публикуются только после успешного чтения всего пакета.
    for (const [key, { file, cache }] of batch)
      cache.set(file, found.get(key) ?? []);
  }
}
