/** Публичная запись не должна исправлять неверные типы кандидатов приведением. */
import { z } from "zod";
import type { Fact } from "../../code-index/fact-graph";
import { FactValidationError } from "../errors";

const address = z.string().min(1);

const candidate = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("indexed"),
    file: address,
    symbol: address,
    repo: address.optional(),
    target: z.enum(["declaration", "binding", "contract"]),
  }),
  z.object({
    kind: z.literal("library"),
    lib: z.object({
      pkg: address,
      name: address,
      i: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    }),
  }),
]);

const candidates = z.object({
  reason: z.enum(["union", "intersection", "scip"]),
  complete: z.boolean(),
  targets: z.array(candidate),
});

export function validateTargetCandidates(fact: Fact): void {
  if (fact.targetCandidates === undefined) return;

  const result = candidates.safeParse(fact.targetCandidates);

  if (!result.success) {
    throw new FactValidationError(
      `Некорректные кандидаты цели ${fact.symbol}: ${result.error.message}`,
      result.error,
    );
  }
}
