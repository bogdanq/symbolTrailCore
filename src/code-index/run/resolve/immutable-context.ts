/** В одном потоке собственный SQL-контекст можно разделять без глубокой копии. */
import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { SemanticContext } from "./protocol.ts";

const reusableGroups = new WeakSet<FactsMap[string]>();

function freezeValue(value: unknown): void {
  if (value === null || typeof value !== "object" || Object.isFrozen(value))
    return;

  for (const nested of Object.values(value)) freezeValue(nested);

  Object.freeze(value);
}

/** Вызывается только для собственных объявлений, заново прочитанных из SQLite. */
export function freezeStoredDeclarations(files: FactsMap): FactsMap {
  for (const group of Object.values(files)) {
    freezeValue(group);
    reusableGroups.add(group);
  }

  return Object.freeze(files);
}

export function copyInlineContext(context: SemanticContext): SemanticContext {
  const canReuse = Object.values(context.declarations).some((files) =>
    Object.values(files).some((group) => reusableGroups.has(group)),
  );

  if (!canReuse) return structuredClone(context);

  const declarations = Object.fromEntries(
    Object.entries(context.declarations).map(([name, files]) => [
      name,
      Object.fromEntries(
        Object.entries(files).map(([id, group]) => [
          id,
          reusableGroups.has(group) ? group : structuredClone(group),
        ]),
      ),
    ]),
  );

  return { ...structuredClone({ ...context, declarations: {} }), declarations };
}
