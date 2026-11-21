/** Разрешение origin через TypeScript; публичные точки входа обогащения фактов. */
import type { FactsMap } from "../model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import type { TscSession } from "../semantic/session.ts";
import type { Symbol } from "../../ts-runtime/sync.ts";
import { originFiles } from "../resolution/paths.ts";
import { LocalFactIndexes } from "../resolution/fact-index.ts";
import { createSessionMemo } from "../semantic/memo.ts";
import { originQueries, type OriginQuery } from "./resolution/queries.ts";
import { TscOriginResolver } from "./resolution/resolver.ts";
import { symbolsAt } from "./symbols/queries.ts";
import type { ImportOriginsByFile } from "../imports/types.ts";

export { anyReceiverFacts, stampLikelyAny } from "./receivers/any.ts";

export { stampOverridesTsc } from "./overrides/stamp.ts";

type QueriedSymbols = ReadonlyMap<OriginQuery, Symbol | undefined>;

const indexesForSession = createSessionMemo(() => new LocalFactIndexes());

const resolversForSession = createSessionMemo(
  () => new WeakMap<FactsMap, TscOriginResolver>(),
);

function symbolsForQueries(
  session: TscSession,
  file: Node,
  queries: OriginQuery[],
): QueriedSymbols | undefined {
  const symbolQueries = queries.filter(
    (query) => query.fact.referenceKind !== "property-key",
  );

  if (symbolQueries.length === 0) return new Map();

  const symbols = symbolsAt(
    session.project.checker,
    file.absPath,
    symbolQueries.map((query) => query.symbolPosition),
    session.project.program,
  );

  if (!symbols) return undefined;

  return new Map(symbolQueries.map((query, index) => [query, symbols[index]]));
}

function symbolForQuery(
  session: TscSession,
  file: Node,
  query: OriginQuery,
  symbols: QueriedSymbols | undefined,
): Symbol | undefined {
  if (query.fact.referenceKind === "property-key") return undefined;

  if (symbols) return symbols.get(query);

  return session.project.checker.getSymbolAtPosition(
    file.absPath,
    query.symbolPosition,
  );
}

function stampQueries(
  session: TscSession,
  file: Node,
  queries: OriginQuery[],
  resolver: TscOriginResolver,
): void {
  const symbols = symbolsForQueries(
    session,
    file,
    queries,
  );

  for (const query of queries) {
    try {
      const symbol = symbolForQuery(
        session,
        file,
        query,
        symbols,
      );

      resolver.stamp(
        file,
        query,
        symbol,
      );
    }

    catch (error) {
      const { fact } = query;
      const message = error instanceof Error ? error.message : String(error);

      process.emitWarning(
        `Не удалось разрешить origin ${file.id}:${fact.line} (${fact.name}): ${message}`,
        { type: "TypeScriptOriginWarning" },
      );
    }
  }
}

export function stampOriginTsc(
  session: TscSession,
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  ids?: ReadonlySet<string>,
  importedByFile?: ImportOriginsByFile,
) {
  const indexes = indexesForSession(session);
  const resolvers = resolversForSession(session);
  let resolver = resolvers.get(factsMap);

  if (!resolver) {
    resolver = new TscOriginResolver(
      session,
      factsMap,
      indexes,
    );

    resolvers.set(factsMap, resolver);
  }

  for (const file of originFiles(fileMap, ids)) {
    const facts = factsMap[file.id]?.facts ?? [];

    const queries = originQueries(
      session,
      file,
      facts,
      indexes,
      importedByFile?.get(file.id),
    );

    if (queries.length === 0) continue;

    stampQueries(
      session,
      file,
      queries,
      resolver,
    );
  }
}
