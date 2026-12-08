/** Имя tool → текстовая карточка. Общий вход stdio MCP и консоли. */
import {
  findCard,
  cyclesCard,
  deadCard,
  reviewCard,
  mapCard,
} from "./facts-query/card/index.ts";
import type { QuerySource } from "./types";
import { readStableIndex } from "./stable-read";
import {
  validateCardInput,
  type CardInput,
  type CardQuery,
  type ToolName,
} from "./tool-input";
import { runCardRuntime } from "./card-runtime.ts";
import type { SourceDeliverySession } from "./source-delivery/session.ts";
import { contextCard } from "./facts-query/card/context/index.ts";

export const TOOL_NAMES = [
  "context",
  "find",
  "cycles",
  "dead",
  "review",
  "map",
] as const;

export type { ToolName } from "./tool-input";

function isToolName(name: string): name is ToolName {
  return (TOOL_NAMES as readonly string[]).includes(name);
}

export async function runCardTool(
  graph: QuerySource,
  name: string,
  args: unknown,
  session?: SourceDeliverySession,
): Promise<string> {
  if (!isToolName(name)) {
    return `Неизвестный tool: ${name}. Есть: ${TOOL_NAMES.join(", ")}`;
  }

  const result = validateCardInput(name, args);

  if (!result.success) return result.error;

  return runValidatedCardTool(
    graph,
    name,
    result.data,
    session,
  );
}

function runValidatedCardTool<Name extends ToolName>(
  graph: QuerySource,
  name: Name,
  args: CardInput<Name>,
  session?: SourceDeliverySession,
): Promise<string> {
  return runCardRuntime<CardQuery<Name>>(
    graph,
    name,
    args.queries,
    (source, _name, query) => cardAdapters[name](source, query),
    session,
  );
}

type CardAdapters = {
  [Name in ToolName]: (
    graph: QuerySource,
    args: CardQuery<Name>,
  ) => string | Promise<string>;
};

const cardAdapters: CardAdapters = {
  context: contextCard,
  find: findCard,
  cycles: cyclesCard,
  dead: deadCard,
  review: reviewCard,
  map: mapCard,
};

export function runCardToolLoaded(
  name: string,
  args: unknown,
  session?: SourceDeliverySession,
): string | { error: string } | Promise<string | { error: string }> {
  if (!isToolName(name)) {
    return `Неизвестный tool: ${name}. Есть: ${TOOL_NAMES.join(", ")}`;
  }

  const result = validateCardInput(name, args);

  if (!result.success) return result.error;

  return runValidatedCardToolLoaded(
    name,
    result.data,
    session,
  );
}

/** Вход для данных, уже проверенных MCP SDK или validateCardInput. */
export function runValidatedCardToolLoaded<Name extends ToolName>(
  name: Name,
  args: CardInput<Name>,
  session?: SourceDeliverySession,
): string | { error: string } | Promise<string | { error: string }> {
  return readStableIndex((graph) =>
    runValidatedCardTool(
      graph,
      name,
      args,
      session,
    ),
  );
}
