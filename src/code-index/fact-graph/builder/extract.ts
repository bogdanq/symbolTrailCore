/** Извлечение фактов и импортных связей из кэша синтаксиса или исходного файла. */
import * as fs from "fs";
import { parseModule } from "../../lang/javascript/parse-module.ts";
import type { BindingScopes } from "../../lang/javascript/binding-scopes.ts";
import type { Fact, FactsMap } from "../model/types.ts";
import type { Node, RawImport } from "../../file-graph/types.ts";
import { resolvedImportsOf } from "../../file-graph/import-targets.ts";
import { localOriginsFromBindings } from "../imports/bindings.ts";
import type { ImportOrigin } from "../imports/types.ts";
import { parsedFilesOf } from "../../run/parse/cache.ts";
import { copyFact } from "./cache.ts";

/** Сырой результат разбора; билдер копирует факты перед обогащением и сохраняет кэш чистым. */
export type PreparsedFile = {
  facts: Fact[];
  bindings: { local: string; source: string; importedName: string }[];
  imports?: RawImport[];
  scopes?: BindingScopes;
};

export function extractFactsOf(
  fileMap: Record<string, Node>,
  extractOnly?: ReadonlySet<string>,
  preparsed?: Map<string, PreparsedFile>,
): {
  factsMap: FactsMap;
  importedByFile: Map<string, Map<string, ImportOrigin>>;
  scopesByFile: Map<string, BindingScopes>;
} {
  const factsMap: FactsMap = {};
  const importedByFile = new Map<string, Map<string, ImportOrigin>>();
  const scopesByFile = new Map<string, BindingScopes>();

  for (const file of Object.values(fileMap)) {
    if (extractOnly && !extractOnly.has(file.id)) continue;

    const cached = parsedFilesOf(fileMap)?.get(file.id);

    const ready =
      preparsed?.get(file.id) ??
      (cached
        ? {
            facts: cached.facts,
            bindings: cached.draft.bindings,
            imports: cached.imports,
            scopes: cached.scopes,
          }
        : undefined);

    let facts: Fact[] = [];
    let imported = new Map<string, ImportOrigin>();

    if (ready) {
      facts = ready.facts.map(copyFact);

      if (ready.scopes) scopesByFile.set(file.id, ready.scopes);

      imported = localOriginsFromBindings(
        file,
        ready.bindings.map((binding) => [binding.local, binding] as const),
        ready.imports ?? cached?.imports,
        resolvedImportsOf(fileMap, file.id),
      );
    }

    else {
      try {
        const code = fs.readFileSync(file.absPath, "utf-8");
        const parsed = parseModule(code, file.id);

        facts = parsed.facts;

        if (parsed.scopes) scopesByFile.set(file.id, parsed.scopes);

        imported = localOriginsFromBindings(
          file,
          parsed.draft.bindings.map(
            (binding) => [binding.local, binding] as const,
          ),
          parsed.imports,
          resolvedImportsOf(fileMap, file.id),
        );
      }

      catch {
        facts = [];
      }
    }

    factsMap[file.id] = { facts };
    importedByFile.set(file.id, imported);
  }

  return { factsMap, importedByFile, scopesByFile };
}
