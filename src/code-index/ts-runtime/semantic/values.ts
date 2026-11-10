import ts from "typescript";
import type { NodeHandle } from "./node-handle.ts";
import type { Project } from "./project.ts";

export class Symbol {
  private handles?: NodeHandle[];
  readonly id: number;
  readonly name: string;
  readonly flags: ts.SymbolFlags;

  constructor(
    readonly raw: ts.Symbol,
    private readonly project: Project,
  ) {
    this.id = project.symbolId(raw);
    this.name = raw.getName();
    this.flags = raw.flags;
  }

  get valueDeclaration(): NodeHandle | undefined {
    return this.project.handle(this.raw.valueDeclaration);
  }

  get declarations(): NodeHandle[] {
    this.handles ??= (this.raw.declarations ?? []).map((node) =>
      this.project.handle(node),
    );

    return this.handles;
  }

  getExport(name: string): Symbol | undefined {
    return this.project.symbol(this.raw.exports?.get(name as ts.__String));
  }

  getParent(): Symbol | undefined {
    const declaration = this.raw.valueDeclaration ?? this.raw.declarations?.[0];
    const owner = declaration?.parent;

    if (!owner) return undefined;

    if (
      ts.isClassLike(owner) ||
      ts.isInterfaceDeclaration(owner) ||
      ts.isEnumDeclaration(owner) ||
      ts.isModuleDeclaration(owner)
    ) {
      if (owner.name) {
        return this.project.symbol(
          this.project.rawChecker.getSymbolAtLocation(owner.name),
        );
      }
    }

    return this.project.symbol(
      this.project.rawChecker.getTypeAtLocation(owner).getSymbol(),
    );
  }
}

export class Type {
  readonly id: number;
  readonly flags: ts.TypeFlags;

  constructor(
    readonly raw: ts.Type,
    private readonly project: Project,
  ) {
    this.id = project.typeId(raw);
    this.flags = raw.flags;
  }

  getBaseTypes(): readonly Type[] | undefined {
    if (!(this.raw.flags & ts.TypeFlags.Object)) return undefined;

    const object = this.raw as ts.ObjectType;

    if (!(object.objectFlags & ts.ObjectFlags.ClassOrInterface))
      return undefined;

    return this.project.rawChecker
      .getBaseTypes(object as ts.InterfaceType)
      .map((raw) => this.project.type(raw));
  }
}

export class Signature {
  readonly declaration?: NodeHandle;

  constructor(
    readonly raw: ts.Signature,
    project: Project,
  ) {
    this.declaration = project.handle(raw.declaration);
  }
}
