/**
 * зона: сырые факты одного файла (decl / call / ref / type)
 * вход: extractFacts(code, fileId) — file-map id (`a.js`), не absPath
 * не сюда: origin / likely (обогащение по файловому графу)
 * grep: extractFacts
 */
import type Parser from "tree-sitter";
import { parseFile } from "../parser.ts";
import type { FactsFile } from "../../../fact-graph/model/types.ts";
import { createWalkContext } from "./walk/context.ts";
import { disambiguateCollidingDecls } from "./walk/fact-emission.ts";
import { visitNode } from "./walk/value-position.ts";
import type { ImportClauseCache } from "../import-clause.ts";
import type { BindingScopes } from "../binding-scopes.ts";

/** Факты уже разобранного дерева. `fileId` — id file-map (`a.js`), не absPath. */
export function factsFromRoot(
  root: Parser.SyntaxNode | null,
  fileId: string,
  source?: string,
  importClauses?: ImportClauseCache,
): FactsFile & { scopes?: BindingScopes } {
  if (!root) return { facts: [] };

  const ctx = createWalkContext(
    fileId,
    visitNode,
    source,
    importClauses,
  );

  ctx.visit(root);
  disambiguateCollidingDecls(ctx.facts, ctx.parentDeclarations);

  return {
    facts: ctx.facts,
    scopes: {
      bindings: [
        ...Array.from(ctx.bindingScopes).flatMap(([fact, scopes]) =>
          scopes.map((scope) => ({
            name: fact.name,
            symbol: fact.symbol,
            ...scope,
          })),
        ),
        ...ctx.unindexedBindings,
      ],
      valueTypes: ctx.valueTypes,
    },
  };
}

export function extractFacts(code: string, fileId: string): FactsFile {
  const { facts } = factsFromRoot(
    parseFile(fileId, code),
    fileId,
    code,
  );

  return { facts };
}
