/** Словарь объявлений передаётся только штатным TS-потокам; исходный каталог сохраняется. */
import type { Fact } from "../../fact-graph/model/types.ts";
import type {
  SemanticContext,
  SemanticWireContext,
} from "../resolve/protocol.ts";
import { isPackedFacts, packFacts, unpackFacts } from "./packed-facts.ts";

export function packSemanticContext(
  context: SemanticContext,
): SemanticWireContext {
  const facts: Fact[] = [];

  const files: NonNullable<SemanticWireContext["packedDeclarations"]>["files"] =
    [];

  for (const [name, catalog] of Object.entries(context.declarations)) {
    const groups: [string, number][] = [];

    for (const [fileId, group] of Object.entries(catalog)) {
      groups.push([fileId, group.facts.length]);

      for (const fact of group.facts) facts.push(fact);
    }

    files.push([name, groups]);
  }

  if (facts.length === 0) return context;

  return {
    ...context,
    declarations: {},
    packedDeclarations: { facts: packFacts(facts), files },
  };
}

/** Только свежий результат postMessage разрешает восстановить rows на месте. */
export function unpackSemanticContext(
  context: SemanticWireContext,
  consumeRows = false,
): SemanticContext {
  const { packedDeclarations, ...metadata } = context;

  if (!packedDeclarations) return context;

  if (!isPackedFacts(packedDeclarations.facts))
    throw new Error("Invalid packed semantic declarations");

  const facts = unpackFacts(packedDeclarations.facts, consumeRows);
  let offset = 0;

  const declarations: SemanticContext["declarations"] = Object.fromEntries(
    packedDeclarations.files.map(
      ([name, files]) =>
        [
          name,
          Object.fromEntries(
            files.map(([fileId, count]) => {
              if (
                !Number.isSafeInteger(count) ||
                count < 0 ||
                count > facts.length - offset
              )
                throw new Error("Invalid packed semantic declaration count");

              const group = { facts: facts.slice(offset, offset + count) };
              offset += count;

              return [fileId, group] as const;
            }),
          ),
        ] as const,
    ),
  );

  if (offset !== facts.length)
    throw new Error("Incomplete packed semantic declarations");

  return { ...metadata, declarations };
}
