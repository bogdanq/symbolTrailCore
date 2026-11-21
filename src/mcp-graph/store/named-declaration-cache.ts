/** Индексы имён и строк внутри кэша одного чтения. */
import type { Fact } from "../../code-index/fact-graph";
import type { DeclRow, GraphData } from "../types";
import { namedDeclarationReads } from "./read-context";

const declarationLines = new WeakMap<Fact[], Map<number, Fact[]>>();

function declarationsAtLine(facts: Fact[], line: number): Fact[] {
  let lines = declarationLines.get(facts);

  if (!lines) {
    lines = new Map();

    for (const fact of facts) {
      const group = lines.get(fact.line) ?? [];
      group.push(fact);
      lines.set(fact.line, group);
    }

    declarationLines.set(facts, lines);
  }

  return lines.get(line) ?? facts;
}

export function rememberNamedDeclarations(
  graph: GraphData,
  name: string,
  rows: readonly DeclRow[],
  file?: string,
): void {
  const cache = namedDeclarationReads(graph);

  if (!cache) return;

  const declarations = new Map<string, Fact[]>();

  if (file != null) declarations.set(JSON.stringify([file, name]), []);

  for (const row of rows) {
    const key = JSON.stringify([row.file, name]);
    const group = declarations.get(key) ?? [];

    if (row.fact.role === "decl") group.push(row.fact);

    declarations.set(key, group);
  }

  for (const [key, facts] of declarations) cache.set(key, facts);
}

export function rememberFileDeclarations(
  cache: Map<string, Fact[]>,
  file: string,
  facts: readonly Fact[],
): void {
  const groups = new Map<string, Fact[]>();

  for (const fact of facts) {
    if (fact.role !== "decl") continue;

    const key = JSON.stringify([file, fact.name]);
    const group = groups.get(key) ?? [];
    group.push(fact);
    groups.set(key, group);
  }

  for (const [key, facts] of groups) cache.set(key, facts);
}

export function cachedNamedDeclarations(
  graph: GraphData,
  name: string,
  file?: string,
  line?: number,
): DeclRow[] | undefined {
  if (file == null) return undefined;

  const cached = namedDeclarationReads(graph)?.get(
    JSON.stringify([file, name]),
  );

  if (!cached) return undefined;

  const facts = line == null ? cached : declarationsAtLine(cached, line);

  return facts.map((fact) =>
    graph.repo ? { file, fact, repo: graph.repo } : { file, fact },
  );
}
