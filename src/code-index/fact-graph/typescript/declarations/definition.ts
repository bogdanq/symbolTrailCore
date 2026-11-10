import {
  isArrowFunction,
  isExportAssignment,
  isFunctionExpression,
  isIdentifier,
  isImportClause,
  isParameterDeclaration,
  isPropertyAssignment,
  isPropertyDeclaration,
  isVariableDeclaration,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import { declarationEnd } from "./fact-match.ts";
import { unwrap } from "../symbols/aliases.ts";
import { assignmentValue } from "./assignment-value.ts";

export function declarationValue(node: TsNode): TsNode | undefined {
  const initializer =
    isVariableDeclaration(node) ||
    isPropertyAssignment(node) ||
    isPropertyDeclaration(node)
      ? node.initializer
      : (assignmentValue(node) ??
        (isExportAssignment(node) && !node.isExportEquals
          ? node.expression
          : undefined));

  return initializer ? unwrap(initializer) : undefined;
}

export function declarationDefinition(
  node: TsNode,
  value: TsNode | undefined,
  symbolName: string,
) {
  const definition =
    isImportClause(node) && node.name
      ? node.name
      : value && (isArrowFunction(value) || isFunctionExpression(value))
        ? value
        : node;

  const start =
    isParameterDeclaration(node) && isIdentifier(node.name)
      ? node.name.getStart(node.getSourceFile())
      : definition.getStart(node.getSourceFile());

  const name =
    "name" in node &&
    node.name &&
    typeof (node.name as { text?: string }).text === "string"
      ? (node.name as { text: string }).text
      : definition !== node || symbolName === "default"
        ? undefined
        : symbolName;

  const end = isParameterDeclaration(node)
    ? undefined
    : declarationEnd(definition);

  return { definition, start, end, name };
}
