import ts from "typescript";
import { getTouchingPropertyName } from "../ast.ts";
import type { Project } from "./project.ts";
import type { Symbol, Type, Signature } from "./values.ts";

export class Checker {
  private readonly raw: ts.TypeChecker;

  constructor(private readonly project: Project) {
    this.raw = project.rawChecker;
  }

  getSymbolAtPosition(file: string, position: number): Symbol | undefined;

  getSymbolAtPosition(
    file: string,
    positions: readonly number[],
  ): (Symbol | undefined)[];

  getSymbolAtPosition(
    file: string,
    positions: number | readonly number[],
  ): Symbol | undefined | (Symbol | undefined)[] {
    const source = this.project.program.getSourceFile(file);

    const lookup = (position: number): Symbol | undefined => {
      if (!source) return undefined;

      return this.getSymbolAtLocation(
        getTouchingPropertyName(source, position),
      );
    };

    return typeof positions === "number"
      ? lookup(positions)
      : positions.map(lookup);
  }

  getSymbolAtLocation(node: ts.Node): Symbol | undefined;

  getSymbolAtLocation(nodes: readonly ts.Node[]): (Symbol | undefined)[];

  getSymbolAtLocation(
    nodes: ts.Node | readonly ts.Node[],
  ): Symbol | undefined | (Symbol | undefined)[] {
    const lookup = (node: ts.Node): Symbol | undefined =>
      this.project.symbol(this.raw.getSymbolAtLocation(node));

    return Array.isArray(nodes) ? nodes.map(lookup) : lookup(nodes as ts.Node);
  }

  getAliasedSymbol(symbol: Symbol): Symbol {
    return this.project.symbol(this.raw.getAliasedSymbol(symbol.raw));
  }

  getRootSymbols(symbol: Symbol): Symbol[] {
    return this.raw
      .getRootSymbols(symbol.raw)
      .map((root) => this.project.symbol(root));
  }

  isUnknownSymbol(symbol: Symbol): boolean {
    return this.raw.isUnknownSymbol(symbol.raw);
  }

  getShorthandAssignmentValueSymbol(node: ts.Node): Symbol | undefined {
    return this.project.symbol(
      this.raw.getShorthandAssignmentValueSymbol(node),
    );
  }

  getResolvedSignature(node: ts.Node): Signature | undefined {
    if (
      !ts.isCallExpression(node) &&
      !ts.isNewExpression(node) &&
      !ts.isTaggedTemplateExpression(node) &&
      !ts.isJsxOpeningElement(node) &&
      !ts.isJsxSelfClosingElement(node)
    )
      return undefined;

    const raw = this.raw.getResolvedSignature(node);

    return raw ? this.project.signature(raw) : undefined;
  }

  getTypeAtLocation(node: ts.Node): Type;

  getTypeAtLocation(nodes: readonly ts.Node[]): Type[];

  getTypeAtLocation(nodes: ts.Node | readonly ts.Node[]): Type | Type[] {
    const lookup = (node: ts.Node): Type =>
      this.project.type(this.raw.getTypeAtLocation(node));

    return Array.isArray(nodes) ? nodes.map(lookup) : lookup(nodes as ts.Node);
  }

  getContextualType(node: ts.Node): Type | undefined {
    return this.project.type(this.raw.getContextualType(node as ts.Expression));
  }

  getNonNullableType(type: Type): Type {
    return this.project.type(this.raw.getNonNullableType(type.raw));
  }

  isTypeAssignableTo(source: Type, target: Type): boolean {
    return this.raw.isTypeAssignableTo(source.raw, target.raw);
  }

  isArrayLikeType(type: Type): boolean {
    return this.raw.isArrayLikeType(type.raw);
  }

  getPropertyOfType(type: Type, name: string): Symbol | undefined {
    return this.project.symbol(this.raw.getPropertyOfType(type.raw, name));
  }

  getTypeOfSymbolAtLocation(symbol: Symbol, node: ts.Node): Type {
    return this.project.type(
      this.raw.getTypeOfSymbolAtLocation(symbol.raw, node),
    );
  }

  getDeclaredTypeOfSymbol(symbol: Symbol): Type {
    return this.project.type(this.raw.getDeclaredTypeOfSymbol(symbol.raw));
  }
}
