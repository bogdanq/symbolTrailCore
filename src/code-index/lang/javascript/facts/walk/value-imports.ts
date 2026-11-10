/** Локальные объявления ESM-импортов с исходным модулем и точным binding. */
import { walkImportClause } from "../../import-clause.ts";
import { stripQuotes } from "../../strip-quotes.ts";
import type { AstNode } from "./ast.ts";
import type { WalkContext } from "./context.ts";
import { emit } from "./fact-emission.ts";

export function visitImport(ctx: WalkContext, node: AstNode): void {
  const sourceNode = node.childForFieldName("source");

  const clause = node.namedChildren.find(
    (child) => child.type === "import_clause",
  );

  if (!sourceNode || !clause) return;

  const source = stripQuotes(sourceNode.text);

  for (const binding of walkImportClause(clause, ctx.importClauses)) {
    emit(
      ctx,
      binding.localNode,
      {
        role: "decl",
        name: binding.local,
        declKind: binding.typeOnly ? "type" : "variable",
        name_start: binding.localNode.startIndex,
        name_end: binding.localNode.endIndex,
        span_start: binding.bindingNode.startIndex,
        span_end: binding.bindingNode.endIndex,
        signature: node.text,
        importBinding: {
          source,
          importedName: binding.importedName,
          ...(binding.typeOnly ? { typeOnly: true } : {}),
        },
      },
    );
  }
}
