/** Разбор и разрешение модулей для точного обхода привязок. */
import * as path from "node:path";
import { resolve } from "../../../../code-index/file-graph/index.ts";
import {
  collectImportBindings,
  parseFile,
} from "../../../../code-index/lang/index.ts";
import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import type { GraphData } from "../../../types.ts";

const EXTENSIONS = [
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
];

const INDEX_FILES = ["index.js", "index.ts", "index.jsx", "index.tsx"];

export type Syntax = NonNullable<ReturnType<typeof parseFile>>;
export type FileRef = { file: string; repo?: string };

export type BindingFile = FileRef & {
  absolute: string;
  graph: GraphData;
  text: string;
  lines: string[];
  facts: Fact[];
  declarations: Map<string, Fact>;
};

type Import = {
  statement: Syntax;
  source: string;
  importedName: string;
};

type Module = {
  root: Syntax;
  imports: Map<string, Import[]>;
  scopes: Map<string, Map<string, Fact[]>>;
};

const modules = new WeakMap<BindingFile, Module | null>();

function importNames(statement: Syntax): string[] {
  const clause = statement.namedChildren.find(
    (node) => node.type === "import_clause",
  );

  if (!clause) return [];

  return clause.namedChildren.flatMap((node) => {
    if (node.type === "identifier") return [node.text];

    if (node.type === "namespace_import") {
      const name = node.namedChildren.find(
        (child) => child.type === "identifier",
      );

      return name ? [name.text] : [];
    }

    return node.descendantsOfType("import_specifier").flatMap((spec) => {
      const name =
        spec.childForFieldName("alias") ?? spec.childForFieldName("name");

      return name ? [name.text] : [];
    });
  });
}

export function moduleOf(file: BindingFile): Module | undefined {
  if (modules.has(file)) return modules.get(file) ?? undefined;

  const root = parseFile(file.file, file.text);

  if (!root || root.hasError) {
    modules.set(file, null);

    return undefined;
  }

  const bindings = collectImportBindings(root);
  const imports = new Map<string, Import[]>();
  const scopes = new Map<string, Map<string, Fact[]>>();

  for (const statement of root.namedChildren) {
    if (statement.type !== "import_statement") continue;

    const source = statement.childForFieldName("source");

    if (!source) continue;

    for (const name of importNames(statement)) {
      const binding = bindings.get(name);

      if (!binding) continue;

      const entries = imports.get(name) ?? [];

      entries.push({
        statement,
        source: source.text.slice(1, -1),
        importedName: binding.importedName,
      });

      imports.set(name, entries);
    }
  }

  for (const fact of file.facts) {
    if (fact.role !== "decl" || fact.importBinding) continue;

    const scope = scopes.get(fact.parent ?? "") ?? new Map<string, Fact[]>();
    const entries = scope.get(fact.name) ?? [];

    entries.push(fact);
    scope.set(fact.name, entries);
    scopes.set(fact.parent ?? "", scope);
  }

  const module = { root, imports, scopes };

  modules.set(file, module);

  return module;
}

export function importedFile(
  file: BindingFile,
  source: string,
): FileRef | undefined {
  if (source.includes("\\")) return undefined;

  const target = resolve(
    path.dirname(file.absolute),
    source,
    file.graph.fileMap,
    () => [],
    EXTENSIONS,
    INDEX_FILES,
    file.graph.meta.root,
  );

  return target ? { file: target, repo: file.repo } : undefined;
}

/** Неоднозначный экспорт не образует доказанного перехода привязки. */
export function exportedBinding(
  module: Module,
  name: string,
): { statement: Syntax; local: string; direct?: boolean } | undefined {
  const matches: { statement: Syntax; local: string; direct?: boolean }[] = [];
  const stars: Syntax[] = [];

  for (const statement of module.root.namedChildren) {
    if (statement.type !== "export_statement") continue;

    const source = statement.childForFieldName("source");

    const clause = statement.namedChildren.find(
      (node) => node.type === "export_clause",
    );

    for (const spec of clause?.namedChildren ?? []) {
      const local = spec.childForFieldName("name");
      const exported = spec.childForFieldName("alias") ?? local;

      if (local && exported?.text === name)
        matches.push({ statement, local: local.text });
    }

    if (source && statement.children.some((node) => node.type === "*"))
      stars.push(statement);

    if (source || clause) continue;

    const isDefault = statement.children.some(
      (node) => node.type === "default",
    );

    if (isDefault) {
      const value = statement.childForFieldName("value");

      if (name === "default" && value?.type === "identifier")
        matches.push({ statement, local: value.text });

      continue;
    }

    const declaration = module.scopes.get("")?.get(name);

    if (
      declaration?.length === 1 &&
      declaration[0].span_start != null &&
      declaration[0].span_end != null &&
      declaration[0].span_start >= statement.startIndex &&
      declaration[0].span_end <= statement.endIndex
    )
      matches.push({ statement, local: name, direct: true });
  }

  if (matches.length === 0 && stars.length === 1 && name !== "default")
    matches.push({ statement: stars[0], local: name });

  if (matches.length !== 1) return;

  return matches[0];
}
