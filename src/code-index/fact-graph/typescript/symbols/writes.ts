/** Проверяем только одноимённые записи, переиспользуя ответы одной TS-сессии. */
import type { Symbol } from "../../../ts-runtime/sync.ts";
import type { TscSession } from "../../semantic/session.ts";
import { createSessionMemo } from "../../semantic/memo.ts";
import { normPath } from "../../resolution/paths.ts";
import { shorthandValueSymbol } from "../bindings/shorthand.ts";
import { symbolsAt } from "./queries.ts";

const resolvedWrites = createSessionMemo(
  () => new Map<string, ReadonlySet<string | number> | undefined>(),
);

type WriteSymbolCache = {
  positionsByFile?: Map<string, number[]>;
  symbolsByFile: Map<string, Map<number, Symbol | undefined>>;
};

const writeSymbols = createSessionMemo<WriteSymbolCache>(() => ({
  symbolsByFile: new Map(),
}));

/** Неизменяемый снимок позволяет один раз запросить все записи каждого файла. */
function writePositions(
  session: TscSession,
  cache: WriteSymbolCache,
): Map<string, number[]> {
  if (cache.positionsByFile) return cache.positionsByFile;

  const positions = new Map<string, Set<number>>();

  for (const sites of session.writeSites?.values() ?? []) {
    for (const site of sites) {
      if (site.position == null) continue;

      const file = positions.get(site.file) ?? new Set<number>();
      file.add(site.position);
      positions.set(site.file, file);
    }
  }

  cache.positionsByFile = new Map(
    [...positions].map(([file, values]) => [file, [...values]]),
  );

  return cache.positionsByFile;
}

/** undefined — стабильный ответ TS; отсутствие записи оставляет API-ошибку повторяемой. */
function symbolsForWriteFile(
  session: TscSession,
  file: string,
): Map<number, Symbol | undefined> {
  const cache = writeSymbols(session);
  const positions = writePositions(session, cache).get(file) ?? [];

  const known =
    cache.symbolsByFile.get(file) ?? new Map<number, Symbol | undefined>();

  cache.symbolsByFile.set(file, known);

  if (known.size === positions.length) return known;

  const missing = positions.filter((position) => !known.has(position));

  const checker = session.project.checker;

  const batch = symbolsAt(
    checker,
    file,
    missing,
    session.project.program,
  );

  for (let index = 0; index < missing.length; index++) {
    const position = missing[index]!;

    try {
      const symbol = batch
        ? batch[index]
        : checker.getSymbolAtPosition(file, position);

      known.set(
        position,
        symbol && !checker.isUnknownSymbol(symbol)
          ? shorthandValueSymbol(
              session,
              file,
              position,
              symbol,
            )
          : undefined,
      );
    }

    catch {
      // Ошибка транспорта или API не является доказанным отсутствием символа.
      continue;
    }
  }

  return known;
}

/** Виртуальный импорт пакета и физический файл обозначают одно место объявления. */
function writeKey(session: TscSession, symbol: Symbol): string | number {
  const handle = symbol.valueDeclaration ?? symbol.declarations[0];

  if (!handle) return symbol.id;

  const file = session.world?.physicalPath(handle.path) ?? handle.path;

  return JSON.stringify([normPath(file), handle.index, handle.kind]);
}

export function unwrittenSymbol(session: TscSession, symbol: Symbol): boolean {
  const sites = session.writeSites;

  if (!sites) return false;

  const candidates = sites.get(symbol.name);

  if (!candidates?.length) return true;

  const memo = resolvedWrites(session);

  if (!memo.has(symbol.name)) {
    const byFile = new Map<string, number[]>();
    const writes = new Set<string | number>();
    let complete = true;
    let retryable = false;

    for (const site of candidates) {
      if (site.position == null) {
        complete = false;
        break;
      }

      const positions = byFile.get(site.file) ?? [];

      positions.push(site.position);
      byFile.set(site.file, positions);
    }

    for (const [file, positions] of byFile) {
      if (!complete) break;

      const symbols = symbolsForWriteFile(session, file);

      for (const position of positions) {
        try {
          if (!symbols.has(position)) {
            complete = false;
            retryable = true;
            break;
          }

          const target = symbols.get(position);

          if (!target) {
            complete = false;
            break;
          }

          writes.add(writeKey(session, target));
        }

        catch {
          complete = false;
          retryable = true;
          break;
        }
      }
    }

    if (!retryable) memo.set(symbol.name, complete ? writes : undefined);
  }

  const writes = memo.get(symbol.name);

  return Boolean(writes && !writes.has(writeKey(session, symbol)));
}
