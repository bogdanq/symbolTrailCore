/** Формат границы объявления и тип возвращаемого значения. */
import type { FactsEnvelope, FactsQuery, QuerySource } from "../../types";
import { usesQuery } from "./dependencies";

/**
 * Хвост `): Type` после `)` списка параметров.
 * `function foo(a: number): string` → `: string`. Нет такого суффикса — ключа нет.
 */
function returnTextOf(signature: string): string | undefined {
  let depth = 0;

  for (let i = 0; i < signature.length; i++) {
    const ch = signature[i];

    if (ch === "(") {
      depth++;
      continue;
    }

    if (ch !== ")" || depth === 0) continue;

    depth--;

    if (depth !== 0) continue;

    let j = i + 1;

    while (j < signature.length && /\s/.test(signature[j]!)) j++;

    if (signature[j] !== ":") continue;

    const text = signature.slice(j).trim();

    if (text === "") return undefined;

    return text;
  }

  return undefined;
}

function stampReturnText(env: FactsEnvelope): FactsEnvelope {
  const signature = env.of?.signature;

  if (!env.of || signature == null) return env;

  const returnText = returnTextOf(signature);

  if (returnText) env.of.returnText = returnText;

  return env;
}

/**
 * Один конверт про `of`: сбор как `view: "depends"`, срез outbound внутри `finish`.
 * `view: "impact"` и опущенный view не подмешивают callers. skeleton не вызывается.
 */
export function boundaryEnvelope(
  src: QuerySource,
  filled: FactsQuery,
): FactsEnvelope {
  const file = filled.file ?? filled.files?.[0];

  const query: FactsQuery = {
    ...filled,
    file,
    via: undefined,
    view: "depends",
    filter: "outbound",
  };

  return stampReturnText(usesQuery(src, query));
}
