import ts from "typescript";

function defaultModule(target: ts.ScriptTarget): ts.ModuleKind {
  if (target === ts.ScriptTarget.ESNext) return ts.ModuleKind.ESNext;

  if (target >= ts.ScriptTarget.ES2022) return ts.ModuleKind.ES2022;

  if (target >= ts.ScriptTarget.ES2020) return ts.ModuleKind.ES2020;

  if (target >= ts.ScriptTarget.ES2015) return ts.ModuleKind.ES2015;

  return ts.ModuleKind.CommonJS;
}

/** Общие настройки индексатора; явно заданные compilerOptions приоритетны. */
export function compilerOptions(input: ts.CompilerOptions): ts.CompilerOptions {
  const target = input.target ?? ts.ScriptTarget.ES2024;
  const module = input.module ?? defaultModule(target);
  let moduleResolution = input.moduleResolution;

  if (moduleResolution === undefined) {
    switch (module) {
      case ts.ModuleKind.Node16:
      case ts.ModuleKind.Node18:
      case ts.ModuleKind.Node20:
        moduleResolution = ts.ModuleResolutionKind.Node16;

        break;

      case ts.ModuleKind.NodeNext:
        moduleResolution = ts.ModuleResolutionKind.NodeNext;

        break;

      default:
        moduleResolution = ts.ModuleResolutionKind.Bundler;
    }
  }

  return {
    allowJs: true,
    strict: true,
    esModuleInterop: true,
    resolveJsonModule: moduleResolution !== ts.ModuleResolutionKind.Classic,
    ...input,
    target,
    module,
    moduleResolution,
  };
}
