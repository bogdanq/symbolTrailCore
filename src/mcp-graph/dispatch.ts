/** Имя tool → текстовая карточка. Общий вход stdio MCP и консоли. */
import {
  callersCard,
  calleesCard,
  findCard,
  shapeCard,
  cyclesCard,
  deadCard,
  reviewCard,
  mapCard,
} from "./facts-query/card/index.ts";
import type { QuerySource } from "./types";
import { readStableIndex } from "./stable-read";
import { validateCardInput } from "./tool-input";
import { runCardRuntime } from "./card-runtime.ts";
import type { SourceDeliverySession } from "./source-delivery/session.ts";

export const TOOL_NAMES = [
  "callers",
  "callees",
  "find",
  "shape",
  "cycles",
  "dead",
  "review",
  "map",
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

function isToolName(name: string): name is ToolName {
  return (TOOL_NAMES as readonly string[]).includes(name);
}

function strArg(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function numArg(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value)
    ? value
    : undefined;
}

function boolArg(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export async function runCardTool(
  graph: QuerySource,
  name: string,
  args: Record<string, unknown>,
  session?: SourceDeliverySession,
): Promise<string> {
  if (!isToolName(name)) {
    return `Неизвестный tool: ${name}. Есть: ${TOOL_NAMES.join(", ")}`;
  }

  const error = validateCardInput(name, args);

  if (error) return error;

  return runValidatedCardTool(
    graph,
    name,
    args,
    session,
  );
}

function runValidatedCardTool(
  graph: QuerySource,
  name: ToolName,
  args: Record<string, unknown>,
  session?: SourceDeliverySession,
): Promise<string> {
  return runCardRuntime(
    graph,
    name,
    args.queries as Record<string, unknown>[],
    runCardToolBody,
    session,
  );
}

type CardAdapter = (
  graph: QuerySource,
  args: Record<string, unknown>,
) => string | Promise<string>;

const cardAdapters: Record<ToolName, CardAdapter> = {
  callers(graph, args) {
    const file = strArg(args.file);

    if (!file) return "Укажи file";

    return callersCard(graph, {
      file,
      symbol: strArg(args.symbol),
      line: numArg(args.line),
      repo: strArg(args.repo),
      more: strArg(args.more),
    });
  },
  callees(graph, args) {
    const file = strArg(args.file);
    const symbol = strArg(args.symbol);

    if (!file || !symbol) return "Укажи file и symbol";

    return calleesCard(graph, {
      file,
      symbol,
      line: numArg(args.line),
      repo: strArg(args.repo),
      more: strArg(args.more),
    });
  },
  find(graph, args) {
    const findArgs = {
      name: strArg(args.name),
      q: typeof args.q === "string" ? args.q : undefined,
      issue: strArg(args.issue),
      sha: strArg(args.sha),
      raw: boolArg(args.raw),
      file: strArg(args.file),
      line: numArg(args.line),
      column: numArg(args.column),
      repo: strArg(args.repo),
      more: strArg(args.more),
    };

    if (
      !findArgs.name &&
      findArgs.q === undefined &&
      !findArgs.issue &&
      !findArgs.sha &&
      !(findArgs.file && findArgs.line != null)
    ) {
      return "Укажи name, q, issue, sha или file+line";
    }

    return findCard(graph, findArgs);
  },
  shape(graph, args) {
    const name = strArg(args.name);

    if (!name) return "Укажи name";

    return shapeCard(graph, {
      name,
      argsCount: numArg(args.argsCount),
      object: typeof args.object === "string" ? args.object : undefined,
      isNew: boolArg(args.isNew),
      form: typeof args.form === "string" ? args.form : undefined,
      file: strArg(args.file),
      repo: strArg(args.repo),
      more: strArg(args.more),
    });
  },
  cycles: (graph, args) =>
    cyclesCard(graph, {
      file: strArg(args.file),
      repo: strArg(args.repo),
      scope: strArg(args.scope),
      more: strArg(args.more),
    }),
  dead: (graph, args) =>
    deadCard(graph, {
      src: strArg(args.src) ?? "",
      repo: strArg(args.repo),
      more: strArg(args.more),
    }),
  review(graph, args) {
    const files = Array.isArray(args.files)
      ? args.files.filter(
          (f): f is string => typeof f === "string" && f.trim() !== "",
        )
      : [];

    if (!files.length) return "Укажи files";

    return reviewCard(graph, { files, repo: strArg(args.repo) });
  },
  map(graph, args) {
    const prefix = strArg(args.prefix);
    const q = typeof args.q === "string" ? args.q : undefined;

    if (!prefix && q === undefined) return "Укажи prefix или q";

    return mapCard(graph, {
      prefix,
      q,
      repo: strArg(args.repo),
      more: strArg(args.more),
    });
  },
};

function runCardToolBody(
  graph: QuerySource,
  name: string,
  args: Record<string, unknown>,
): string | Promise<string> {
  if (!isToolName(name)) {
    return `Неизвестный tool: ${name}. Есть: ${TOOL_NAMES.join(", ")}`;
  }

  return cardAdapters[name](graph, args);
}

export function runCardToolLoaded(
  name: string,
  args: Record<string, unknown>,
  session?: SourceDeliverySession,
): string | { error: string } | Promise<string | { error: string }> {
  if (!isToolName(name)) {
    return `Неизвестный tool: ${name}. Есть: ${TOOL_NAMES.join(", ")}`;
  }

  const error = validateCardInput(name, args);

  if (error) return error;

  return readStableIndex((graph) =>
    runValidatedCardTool(
      graph,
      name,
      args,
      session,
    ),
  );
}
