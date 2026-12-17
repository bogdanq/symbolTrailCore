/** Поиск локальных привязок по ссылкам и диапазонам исходного текста. */
import { identOffset, type Fact } from "../../../code-index/fact-graph";
import { asIndex } from "../../load";
import { sourceText } from "../../snippet";
import {
  factsByOrigin,
  factsByBinding,
  factsByInitializedBy,
  bindingDeclarationsOf,
  declFactBySymbol,
} from "../../store";
import type { DeclRow, GraphData, QuerySource } from "../../types";
import { graphForRow } from "../shared";

export type BindingAlias = {
  file: string;
  name: string;
  symbol: string;
  repo?: string;
  resultUsage?: true;
};

type BindingFile = { code: string; bindings: Fact[] };
export type BindingTarget = { symbol: string; repo?: string };

export function isBindingReference(fact: Fact): boolean {
  if (fact.role === "ref") return fact.referenceKind !== "property-key";

  // У JSX-тега вызов начинается с «<», до имени компонента.
  return (
    fact.role === "call" &&
    fact.call_start != null &&
    fact.name_start != null &&
    fact.call_start < fact.name_start
  );
}

const MEMBER_OWNER_KINDS = new Set<Fact["declKind"]>([
  "variable",
  "object",
  "class",
  "type",
]);

export function targetKey(target: BindingTarget): string {
  return JSON.stringify([target.repo, target.symbol]);
}

/** Свойство внутри callback не подменяет охватывающий лексический binding. */
function lexicalBindings(graph: GraphData, file: string): Fact[] {
  const bindings = bindingDeclarationsOf(graph, file);

  const declarations = new Map<string, Fact | undefined>(
    bindings.map((binding) => [binding.symbol, binding]),
  );

  return bindings.filter((binding) => {
    if (!binding.parent) return true;

    if (!declarations.has(binding.parent))
      declarations.set(
        binding.parent,
        declFactBySymbol(
          graph,
          file,
          binding.parent,
        ),
      );

    return !MEMBER_OWNER_KINDS.has(declarations.get(binding.parent)?.declKind);
  });
}

/** При равном начале сохраняем последнее объявление, как при прежнем reduce. */
function tightestBinding(bindings: Fact[], pos: number): Fact | undefined {
  let match: Fact | undefined;
  let matchStart = -Infinity;

  for (const binding of bindings) {
    if (
      binding.span_start == null ||
      binding.span_end == null ||
      binding.span_start > pos ||
      pos >= binding.span_end
    )
      continue;

    if (!match || binding.span_start >= matchStart) {
      match = binding;
      matchStart = binding.span_start;
    }
  }

  return match;
}

/** Имя-получатель и аргумент не превращают результат выражения в его alias. */
function directBindingReference(
  code: string,
  binding: Fact,
  reference: Fact,
  pos: number,
): boolean {
  if (
    reference.role !== "ref" ||
    reference.object ||
    binding.span_start == null ||
    binding.span_end == null
  )
    return false;

  const before = code.slice(binding.span_start, pos);
  const assignment = before.lastIndexOf("=");

  if (assignment < 0) return false;

  const opening = before.slice(assignment + 1).trim();

  const closing = code
    .slice(pos + reference.name.length, binding.span_end)
    .trim();

  return (
    /^\(*$/.test(opening) &&
    /^\)*$/.test(closing) &&
    opening.length === closing.length
  );
}

function bindingFileReader(src: QuerySource) {
  const index = asIndex(src);
  const files = new Map<string, BindingFile | undefined>();

  return (row: DeclRow): BindingFile | undefined => {
    const key = JSON.stringify([row.repo, row.file]);

    if (!files.has(key)) {
      const graph = graphForRow(index, row);
      const code = sourceText(graph.fileMap[row.file]?.absPath);

      files.set(
        key,
        code ? { code, bindings: lexicalBindings(graph, row.file) } : undefined,
      );
    }

    return files.get(key);
  };
}

function referenceBinding(
  file: BindingFile,
  reference: Fact,
  direct: boolean,
): Fact | undefined {
  // Сохраняем JSX внутри обёрток. Обычные вызовы связываются через initializedBy.
  if (
    reference.role === "call" &&
    (reference.call_start == null || file.code[reference.call_start] !== "<")
  )
    return;

  const pos = identOffset(file.code, reference);

  if (pos == null) return undefined;

  const binding = tightestBinding(file.bindings, pos);

  if (!binding?.symbol || binding.initializedBy) return undefined;

  if (
    direct &&
    !directBindingReference(
      file.code,
      binding,
      reference,
      pos,
    )
  )
    return undefined;

  return binding;
}

/** Кэш действует только на время одного запроса и не переживает публикацию индекса. */
export function bindingLookup(
  src: QuerySource,
): (target: BindingTarget) => BindingAlias[] {
  const readFile = bindingFileReader(src);

  return (target) => {
    const found = new Map<string, BindingAlias>();
    const selectedKey = targetKey(target);

    const references = [
      ...factsByOrigin(src, target).map((row) => ({ row, direct: false })),
      ...factsByBinding(src, target).map((row) => ({ row, direct: true })),
    ];

    for (const { row, direct } of references) {
      const imported = row.fact.role === "decl" && row.fact.importBinding;
      let binding = imported ? row.fact : undefined;

      if (!binding) {
        if (!isBindingReference(row.fact)) continue;

        const file = readFile(row);

        if (!file) continue;

        binding = referenceBinding(
          file,
          row.fact,
          direct,
        );
      }

      if (!binding) continue;

      const alias: BindingAlias = {
        file: row.file,
        name: binding.name,
        symbol: binding.symbol,
        repo: row.repo ?? target.repo,
      };

      const key = targetKey(alias);

      if (key === selectedKey || (!imported && found.has(key))) continue;

      found.set(key, alias);
    }

    for (const { file, fact, repo } of factsByInitializedBy(src, target)) {
      const result: BindingAlias = {
        file,
        name: fact.name,
        symbol: fact.symbol,
        repo,
        resultUsage: true,
      };

      found.set(targetKey(result), result);
    }

    return [...found.values()];
  };
}
