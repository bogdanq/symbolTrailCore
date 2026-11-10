/** Обход точных привязок и экспортов без угадывания неизвестных переходов. */
import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import type { DeclRow } from "../../../types.ts";
import {
  exportedBinding,
  importedFile,
  moduleOf,
  type BindingFile,
  type FileRef,
  type Syntax,
} from "./binding-module.ts";

export type { BindingFile } from "./binding-module.ts";

const MAX_DEPTH = 6;
const MAX_BINDINGS = 16;

export type BindingRange = FileRef & { start: number; end: number };

type Walk = {
  read: (target: FileRef) => BindingFile | undefined;
  visited: Set<string>;
  ranges: BindingRange[];
};

function include(walk: Walk, file: BindingFile, node: Syntax): void {
  const range = {
    file: file.file,
    repo: file.repo,
    start: node.startPosition.row + 1,
    end: node.endPosition.row + (node.endPosition.column > 0 ? 1 : 0),
  };

  walk.ranges.push(range);
}

function claim(walk: Walk, key: unknown[], depth: number): boolean {
  if (depth > MAX_DEPTH || walk.visited.size >= MAX_BINDINGS) return false;

  const identity = JSON.stringify(key);

  if (walk.visited.has(identity)) return false;

  walk.visited.add(identity);

  return true;
}

/** Внутренние объявления исключаются консервативно, включая затенение во вложенных блоках. */
function dependencies(
  walk: Walk,
  file: BindingFile,
  start: number,
  end: number,
  scope: string | undefined,
  depth: number,
): void {
  const module = moduleOf(file);

  if (!module) return;

  const local = new Set(
    file.facts
      .filter(
        (fact) =>
          fact.role === "decl" &&
          fact.span_start != null &&
          fact.span_end != null &&
          fact.span_start >= start &&
          fact.span_end <= end,
      )
      .map((fact) => fact.name),
  );

  const names = new Set(
    module.root
      .descendantsOfType([
        "identifier",
        "type_identifier",
        "shorthand_property_identifier",
      ])
      .filter((node) => node.startIndex >= start && node.endIndex <= end)
      .map((node) => node.text),
  );

  for (const name of names) {
    if (local.has(name)) continue;

    followName(
      walk,
      file,
      name,
      scope,
      depth,
    );
  }
}

function followName(
  walk: Walk,
  file: BindingFile,
  name: string,
  scope: string | undefined,
  depth: number,
): void {
  const module = moduleOf(file);

  if (!module) return;

  let parent = scope;
  let declarations: Fact[] | undefined;
  const parents = new Set<string>();

  while (parent && !parents.has(parent)) {
    parents.add(parent);
    declarations = module.scopes.get(parent)?.get(name);

    if (declarations) break;

    parent = file.declarations.get(parent)?.parent;
  }

  declarations ??= module.scopes.get("")?.get(name);

  if (declarations) {
    if (declarations.length !== 1) return;

    const declaration = declarations[0];
    const { span_start: start, span_end: end } = declaration;

    if (declaration.declKind !== "variable" || start == null || end == null)
      return;

    const node = module.root.namedDescendantForIndex(start, end - 1);

    if (node.type !== "variable_declarator") return;

    if (
      !claim(
        walk,
        [file.repo, file.file, scope, name],
        depth,
      )
    )
      return;

    let statement = node.parent;

    if (
      !statement ||
      !["lexical_declaration", "variable_declaration"].includes(statement.type)
    )
      return;

    if (statement.parent?.type === "export_statement")
      statement = statement.parent;

    include(
      walk,
      file,
      statement,
    );

    const value = node.childForFieldName("value");

    if (value) {
      dependencies(
        walk,
        file,
        value.startIndex,
        value.endIndex,
        declaration.parent,
        depth + 1,
      );
    }

    return;
  }

  const imports = module.imports.get(name);

  if (imports?.length !== 1) return;

  const binding = imports[0];

  if (
    !claim(
      walk,
      [file.repo, file.file, scope, name],
      depth,
    )
  )
    return;

  include(
    walk,
    file,
    binding.statement,
  );

  const target = importedFile(file, binding.source);

  if (!target || binding.importedName === "*") return;

  const next = walk.read(target);

  if (next)
    followExport(
      walk,
      next,
      binding.importedName,
      depth + 1,
    );
}

function followExport(
  walk: Walk,
  file: BindingFile,
  name: string,
  depth: number,
): void {
  if (
    !claim(
      walk,
      [file.repo, file.file, "export", name],
      depth,
    )
  )
    return;

  const module = moduleOf(file);

  if (!module) return;

  const binding = exportedBinding(module, name);

  if (!binding) return;

  const { statement, local, direct } = binding;

  if (direct) {
    followName(
      walk,
      file,
      local,
      undefined,
      depth + 1,
    );

    return;
  }

  include(
    walk,
    file,
    statement,
  );

  const source = statement.childForFieldName("source");

  if (!source) {
    followName(
      walk,
      file,
      local,
      undefined,
      depth + 1,
    );

    return;
  }

  const target = importedFile(file, source.text.slice(1, -1));
  const next = target ? walk.read(target) : undefined;

  if (next)
    followExport(
      walk,
      next,
      local,
      depth + 1,
    );
}

/** Только точные текущие строки привязок; неизвестный переход не угадывается. */
export function bindingRanges(
  owner: DeclRow,
  read: Walk["read"],
): BindingRange[] {
  const file = read(owner);
  const { span_start: start, span_end: end } = owner.fact;

  if (!file || start == null || end == null) return [];

  const walk: Walk = { read, visited: new Set(), ranges: [] };

  dependencies(
    walk,
    file,
    start,
    end,
    owner.fact.symbol,
    0,
  );

  return walk.ranges;
}
