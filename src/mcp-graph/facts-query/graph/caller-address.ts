/** Чтение объявления по точному индексному адресу использования. */
import type { Fact } from "../../../code-index/fact-graph";
import { declFactBySymbol } from "../../store";
import { addressGraphReader } from "../../store/addresses.ts";
import type { QuerySource } from "../../types";
import type { Located } from "../locate";

export type CallerPoint = Extract<Located, { fileId: string }>;

export function declarationAt(
  src: QuerySource,
  target: NonNullable<Fact["origin"]>,
  fallbackRepo: string | undefined,
): CallerPoint | undefined {
  if (!target.symbol) return undefined;

  const repo = target.repo ?? fallbackRepo;
  const home = addressGraphReader(src)({ ...target, repo });

  const fact =
    home &&
    declFactBySymbol(
      home,
      target.file,
      target.symbol,
    );

  if (!fact) return undefined;

  return {
    fileId: target.file,
    fact,
    name: fact.name,
    ...(repo ? { repo } : {}),
  };
}
