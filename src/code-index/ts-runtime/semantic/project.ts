import ts from "typescript";
import { Checker } from "./checker.ts";
import { NodeHandle } from "./node-handle.ts";
import { Symbol, Type, Signature } from "./values.ts";

let nextSymbolId = 0;
let nextTypeId = 0;

export class Program {
  constructor(readonly raw: ts.Program) {}

  getSourceFile(file: string): ts.SourceFile | undefined {
    return this.raw.getSourceFile(file);
  }

  getCompilerOptions(): ts.CompilerOptions {
    return this.raw.getCompilerOptions();
  }

  getSourceFileMetadata(file: string) {
    const source = this.raw.getSourceFile(file);

    if (!source) return undefined;

    return {
      fileName: source.fileName,
      isDefaultLibrary: this.raw.isSourceFileDefaultLibrary(source),
      isFromExternalLibrary: this.raw.isSourceFileFromExternalLibrary(source),
    };
  }

  getSourceFileMetadataByPath(file: string) {
    return this.getSourceFileMetadata(file);
  }

  isSourceFileDefaultLibrary(source: ts.SourceFile): boolean {
    return this.raw.isSourceFileDefaultLibrary(source);
  }

  getConfigFileParsingDiagnostics(): readonly ts.Diagnostic[] {
    return this.raw.getConfigFileParsingDiagnostics();
  }
}

export class Project {
  readonly id: string;
  readonly program: Program;
  readonly rawChecker: ts.TypeChecker;
  readonly checker: Checker;
  private readonly symbols = new WeakMap<ts.Symbol, Symbol>();
  private readonly types = new WeakMap<ts.Type, Type>();
  private readonly handles = new WeakMap<ts.Node, NodeHandle>();
  private readonly signatures = new WeakMap<ts.Signature, Signature>();
  private readonly symbolIds = new WeakMap<ts.Symbol, number>();
  private readonly typeIds = new WeakMap<ts.Type, number>();

  constructor(
    raw: ts.Program,
    readonly configFileName: string,
  ) {
    this.id = configFileName;
    this.program = new Program(raw);
    this.rawChecker = raw.getTypeChecker();
    this.checker = new Checker(this);
  }

  symbolId(raw: ts.Symbol): number {
    let id = this.symbolIds.get(raw);

    if (id === undefined) {
      nextSymbolId += 1;
      id = nextSymbolId;
      this.symbolIds.set(raw, id);
    }

    return id;
  }

  typeId(raw: ts.Type): number {
    let id = this.typeIds.get(raw);

    if (id === undefined) {
      nextTypeId += 1;
      id = nextTypeId;
      this.typeIds.set(raw, id);
    }

    return id;
  }

  symbol(raw: ts.Symbol): Symbol;

  symbol(raw: ts.Symbol | undefined): Symbol | undefined;

  symbol(raw: ts.Symbol | undefined): Symbol | undefined {
    if (!raw) return undefined;

    let symbol = this.symbols.get(raw);

    if (!symbol) {
      symbol = new Symbol(raw, this);
      this.symbols.set(raw, symbol);
    }

    return symbol;
  }

  type(raw: ts.Type): Type;

  type(raw: ts.Type | undefined): Type | undefined;

  type(raw: ts.Type | undefined): Type | undefined {
    if (!raw) return undefined;

    let type = this.types.get(raw);

    if (!type) {
      type = new Type(raw, this);
      this.types.set(raw, type);
    }

    return type;
  }

  handle(node: ts.Node): NodeHandle;

  handle(node: ts.Node | undefined): NodeHandle | undefined;

  handle(node: ts.Node | undefined): NodeHandle | undefined {
    if (!node) return undefined;

    let handle = this.handles.get(node);

    if (!handle) {
      handle = new NodeHandle(node);
      this.handles.set(node, handle);
    }

    return handle;
  }

  signature(raw: ts.Signature): Signature {
    let signature = this.signatures.get(raw);

    if (!signature) {
      signature = new Signature(raw, this);
      this.signatures.set(raw, signature);
    }

    return signature;
  }
}
