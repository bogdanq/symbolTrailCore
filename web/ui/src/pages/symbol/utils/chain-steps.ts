import type { ChainRow, PropertyContract } from "@/api/chain/types";
import {
  declarationAt,
  isGraphUse,
  type indexDeclarations,
  type UseRole,
} from "@/shared/utils/graph-relations";

export type StepLink = {
  from: string;
  to: string;
  role: UseRole | "result";
  name: string;
  originRepo: string | null;
  originFile: string | null;
  file: string;
  line: number;
};

type Declarations = ReturnType<typeof indexDeclarations>;

function resultBinding(row: ChainRow, declarations: Declarations["bySymbol"]) {
  if (!row.resultBinding) return;

  if (row.role === "call" || (row.role === "ref" && row.access === "read"))
    return declarations.get(row.resultBinding);
}

function collectSteps(
  rows: readonly ChainRow[],
  { byFile, bySymbol }: Declarations,
) {
  const steps: StepLink[] = [];
  const seen = new Set<string>();

  function addStep(from: string, row: ChainRow, local?: ChainRow) {
    const to = local?.symbol ?? row.originSymbol;

    if (!to) return;

    const role = row.role === "decl" ? "result" : row.role;
    // У прямого вызова приоритет перед связью результата для той же пары.
    const key = `${from}\0${to}\0${role === "result" ? "call" : role}`;

    if (seen.has(key)) return;

    seen.add(key);

    steps.push({
      from,
      to,
      role,
      name: row.name,
      originRepo: local ? null : row.originRepo,
      originFile: local?.file ?? row.originFile,
      file: row.file,
      line: row.line,
    });
  }

  for (const row of rows) {
    const direct = isGraphUse(row);
    const binding = resultBinding(row, bySymbol);

    if (!direct && !binding) continue;

    const decl = declarationAt(byFile, row);

    if (!decl) continue;

    if (direct) addStep(decl.symbol, row);

    if (binding)
      addStep(
        decl.symbol,
        row,
        binding,
      );
  }

  // При деструктуризации вызов лежит вне диапазонов отдельных переменных.
  for (const row of bySymbol.values()) {
    if (!row.initializedBy) continue;

    const producer = bySymbol.get(row.initializedBy);

    if (producer)
      addStep(
        row.symbol,
        row,
        producer,
      );
  }

  return { steps, seen };
}

export function chainSteps(
  rows: readonly ChainRow[],
  index: Declarations,
  rootSymbol: string,
  contract?: PropertyContract,
): StepLink[] {
  const { steps, seen } = collectSteps(rows, index);

  if (
    contract &&
    contract.symbol !== rootSymbol &&
    !seen.has(`${rootSymbol}\0${contract.symbol}\0type`)
  ) {
    steps.push({
      from: rootSymbol,
      to: contract.symbol,
      role: "type",
      name: contract.keyName,
      file: contract.keyFile,
      line: contract.keyLine,
      originRepo: contract.repo,
      originFile: contract.file,
    });
  }

  return steps;
}
