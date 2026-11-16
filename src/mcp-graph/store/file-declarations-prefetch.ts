/** Пакетное чтение объявлений с изоляцией соединений и кэшей. */
import type { Fact } from "../../code-index/fact-graph";
import { sqlFileDeclarations, type IndexDb } from "../../sqlite/store";
import type { QuerySource } from "../types";
import { addressGraphReader, type FileAddress } from "./addresses";
import { declarationReads, fileReads } from "./read-context";

type FileBatch = {
  repo: string;
  file: string;
  cache: Map<string, Fact[]>;
  declarations: Map<string, Fact | undefined> | undefined;
};

function rememberDeclarations(batch: FileBatch, facts: Fact[]): void {
  batch.cache.set(batch.file, facts);

  for (const fact of facts) {
    const key = JSON.stringify([batch.file, fact.symbol]);

    if (!batch.declarations?.has(key)) batch.declarations?.set(key, fact);
  }
}

/** Объявления выбранных файлов читаются пакетами без вызовов и ссылок. */
export function prefetchFileDeclarations(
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

    const fileBatch: FileBatch = {
      repo: graph.sql.repo,
      file: target.file,
      cache,
      declarations: declarationReads(graph),
    };

    const facts = fileReads(graph, "files")?.get(target.file);

    if (facts) {
      rememberDeclarations(
        fileBatch,
        facts.filter((fact) => fact.role === "decl"),
      );

      continue;
    }

    let batch = pending.get(graph.sql.db);

    if (!batch) {
      batch = new Map();
      pending.set(graph.sql.db, batch);
    }

    batch.set(JSON.stringify([graph.sql.repo, target.file]), fileBatch);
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
    for (const [key, fileBatch] of batch)
      rememberDeclarations(fileBatch, found.get(key) ?? []);
  }
}
