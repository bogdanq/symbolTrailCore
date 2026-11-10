/** SQL-гидратация имён с проверкой перегрузок перед повторным использованием факта. */
import type { Fact } from "../../code-index/fact-graph";
import {
  sqlNamedDeclarationCounts,
  sqlNamedDeclarations,
  type IndexDb,
} from "../../sqlite/store";
import type { FileAddress } from "./addresses";

export type NamedAddress = FileAddress & { name: string };

export type PendingNamedDeclaration = {
  target: NamedAddress & { repo: string };
  cache: Map<string, Fact[]>;
  key: string;
  known?: Fact;
};

export function hydrateNamedDeclarations(
  db: IndexDb,
  batch: ReadonlyMap<string, PendingNamedDeclaration>,
): void {
  const found = new Map<string, Fact[]>();

  const cached = [...batch.values()].filter((item) => item.known);

  // Адресный кэш достаточен только после проверки уникальности имени в файле.
  for (const row of sqlNamedDeclarationCounts(
    db,
    cached.map((item) => item.target),
  )) {
    const key = JSON.stringify([row.repo, row.file, row.name]);

    if (row.n === 1) found.set(key, [batch.get(key)!.known!]);
  }

  for (const row of sqlNamedDeclarations(
    db,
    [...batch]
      .filter(([key]) => !found.has(key))
      .map(([, item]) => item.target),
  )) {
    const key = JSON.stringify([row.repo, row.file, row.fact.name]);
    const group = found.get(key) ?? [];
    group.push(row.fact);
    found.set(key, group);
  }

  for (const [key, item] of batch)
    item.cache.set(item.key, found.get(key) ?? []);
}
