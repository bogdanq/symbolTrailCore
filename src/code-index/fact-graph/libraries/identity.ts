/** Идентичность внешней декларации не зависит от порядка обхода и абсолютного пути. */
import * as path from "node:path";
import { SyntaxKind, type Node as TsNode } from "../../ts-runtime/ast.ts";
import type { Symbol } from "../../ts-runtime/sync.ts";
import type { LibCard } from "../model/types.ts";
import { packageIdentity, type PackageIdentities } from "./package.ts";

export type { PackageIdentities } from "./package.ts";

function namedDescriptor(node: TsNode): string | undefined {
  if (
    node.kind === SyntaxKind.TypeLiteral ||
    node.kind === SyntaxKind.ObjectLiteralExpression ||
    node.kind === SyntaxKind.FunctionType
  )
    return `anonymous${node.getStart()}:`;

  const name = (node as TsNode & { name?: TsNode }).name?.getText();

  if (node.kind === SyntaxKind.Constructor) return "<constructor>().";

  if (!name) return undefined;

  switch (node.kind) {
    case SyntaxKind.ClassDeclaration:
    case SyntaxKind.InterfaceDeclaration:
    case SyntaxKind.TypeAliasDeclaration:
    case SyntaxKind.EnumDeclaration:
      return `${name}#`;
    case SyntaxKind.MethodDeclaration:
    case SyntaxKind.MethodSignature:
    case SyntaxKind.FunctionDeclaration:
      return `${name}().`;
    case SyntaxKind.ModuleDeclaration:
      return `${name}/`;
    case SyntaxKind.PropertySignature:
    case SyntaxKind.PropertyDeclaration:
    case SyntaxKind.VariableDeclaration:
    case SyntaxKind.EnumMember:
      return `${name}.`;
    case SyntaxKind.Parameter:
      return `(${name})`;
    default:
      return undefined;
  }
}

export function libraryIdentity(
  node: TsNode,
  symbol: Symbol,
  packages: PackageIdentities,
): Pick<LibCard, "pkg" | "version" | "symbol"> | undefined {
  const source = node.getSourceFile();

  const pkg = packageIdentity(path.dirname(source.fileName), packages);

  if (!pkg) return undefined;

  const descriptors: string[] = [];

  for (
    let current: TsNode | undefined = node;
    current && current !== source;
    current = current.parent
  ) {
    const descriptor = namedDescriptor(current);

    if (descriptor) descriptors.push(descriptor);
  }

  const relative = path
    .relative(pkg.root, source.fileName)
    .split(path.sep)
    .join("/");

  const declaration =
    descriptors.length > 0
      ? descriptors.reverse().join("")
      : symbol.name === "*" || node.kind === SyntaxKind.SourceFile
        ? ""
        : `${symbol.name}.`;

  return {
    pkg: pkg.name,
    ...(pkg.version ? { version: pkg.version } : {}),
    symbol: `${relative}/${declaration}`,
  };
}
