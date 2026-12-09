/** Общая валидация и MCP-схемы упорядоченных массивов запросов. */
import { z } from "zod";
import {
  ContinuationError,
  readContinuation,
} from "./facts-query/card/shared/continuation.ts";
import { parseMapMore } from "./facts-query/card/map/more.ts";
import { selectedCandidate } from "./facts-query/card/shared/candidate-selection.ts";
import {
  hasDeliveryPrefix,
  readDeliveryCursor,
} from "./facts-query/card/shared/delivery/cursor.ts";

const MAX_CARD_QUERIES = 8;

const optionalTextArg = z
  .string()
  .transform((value) => (value.trim() ? value : undefined))
  .optional();

const fileArg = optionalTextArg.describe(
  "Snapshot-root-relative file ID or absolute path",
);

const symbolArg = optionalTextArg.describe(
  "Export or declaration name in the file",
);

const lineArg = z
  .number()
  .int()
  .positive()
  .optional()
  .describe("1-based line in file");

const columnArg = z
  .number()
  .int()
  .positive()
  .optional()
  .describe("1-based column with file+line to distinguish indexed occurrences");

const repoArg = optionalTextArg.describe(
  "Optional snapshot name, not a directory name. Omit when unknown.",
);

const scopeArg = z
  .enum(["repo"])
  .optional()
  .describe(
    '"repo" selects global snapshot cycles; file/repo filters are ignored',
  );

const continuationArg = z
  .string()
  .superRefine((value, context) => {
    try {
      if (!readDeliveryCursor(value)) readContinuation(value);
    }

    catch (error) {
      if (!(error instanceof ContinuationError)) throw error;

      context.addIssue({
        code: "custom",
        message: `${error.message}; restart the original query`,
      });
    }
  })
  .optional()
  .describe(
    "Copy the opaque continuation from page; manual all starts the complete selection at the beginning; already delivered source remains omitted",
  );

const moreArg = continuationArg.transform((value) =>
  value?.trim() ? value : undefined,
);

const deliveryArg = continuationArg.describe(
  "Copy the opaque delivery continuation from page",
);

const querySchemas = {
  context: z.strictObject({
    file: z
      .string()
      .min(1)
      .regex(/\S/)
      .describe("Snapshot-root-relative file ID or absolute path"),
    symbol: symbolArg.describe(
      "Declaration name or exact indexed symbol. Required for incoming or outgoing. Omit to list file declarations.",
    ),
    line: lineArg,
    repo: repoArg,
    direction: z
      .enum(["incoming", "outgoing", "both"])
      .default("both")
      .describe(
        "With symbol, choose incoming for consumers, outgoing for calls, or both (default). Omit direction when listing file declarations.",
      ),
    more: moreArg.transform((value) => value?.trim()),
  }),
  find: z.strictObject({
    name: optionalTextArg.describe(
      "Declaration, call, reference or import name",
    ),
    q: z
      .string()
      .optional()
      .describe(
        "Semantic vector search phrase; empty or missing vectors yields no-semantic",
      ),
    issue: optionalTextArg.describe("Issue key such as GRAPH-12"),
    sha: optionalTextArg.describe("Full hexadecimal commit SHA"),
    raw: z
      .boolean()
      .optional()
      .describe(
        "Return original find hits without anonymous/local grouping; keeps search limits and selectors",
      ),
    file: fileArg,
    line: lineArg,
    column: columnArg,
    repo: repoArg,
    more: moreArg,
  }),
  cycles: z.strictObject({
    file: fileArg,
    repo: repoArg,
    scope: scopeArg,
    more: deliveryArg,
  }),
  dead: z.strictObject({
    src: z
      .string()
      .min(1)
      .regex(/\S/)
      .describe("Path to an indexed file or folder"),
    repo: repoArg,
    more: moreArg,
  }),
  map: z.strictObject({
    prefix: optionalTextArg.describe(
      "Indexed file/folder prefix relative to the snapshot root",
    ),
    q: z
      .string()
      .optional()
      .describe(
        "Semantic vector area search phrase; empty or missing vectors yields no-semantic",
      ),
    repo: repoArg,
    more: moreArg,
  }),
  review: z.strictObject({
    files: z
      .array(z.string().min(1).regex(/\S/))
      .min(1)
      .describe("Files in one shared review scope"),
    repo: repoArg,
    more: deliveryArg,
  }),
};

function selectionError(
  name: string,
  args: Record<string, unknown>,
): string | undefined {
  const present = (key: string) =>
    typeof args[key] === "string" && args[key].trim() !== "";

  const delivery =
    typeof args.more === "string" && hasDeliveryPrefix(args.more);

  if (
    (name === "review" || name === "cycles") &&
    args.more !== undefined &&
    !delivery
  )
    return "more: use only the supplied delivery continuation";

  if (
    name === "find" &&
    !present("name") &&
    args.q === undefined &&
    !present("issue") &&
    !present("sha") &&
    !(present("file") && args.line)
  ) {
    return "Укажи name, q, issue, sha или file+line";
  }

  if (name === "map" && !present("prefix") && args.q === undefined)
    return "Укажи prefix или q";

  if (name === "context") {
    if (!present("symbol") && args.direction !== "both")
      return "direction: select a symbol to choose one direction";

    const more = args.more;

    if (
      typeof more === "string" &&
      more !== "all" &&
      !more.startsWith("page:")
    ) {
      try {
        if (present("symbol") && selectedCandidate(more)) return undefined;
      }

      catch {
        return "more: invalid context candidate";
      }

      if (present("symbol") && args.direction !== "both") return undefined;

      return "more: use all or a supplied context continuation";
    }
  }

  if (name === "map" && typeof args.more === "string" && !delivery) {
    try {
      parseMapMore(args.more);
    }

    catch (error) {
      if (!(error instanceof ContinuationError)) throw error;

      return "more: expected page token, all, or a supplied section offset";
    }
  }

  return undefined;
}

function batchSchema<T extends z.ZodRawShape>(
  name: string,
  selection: z.ZodObject<T>,
) {
  const query = selection.superRefine((args, context) => {
    const error = selectionError(name, args);

    if (error) context.addIssue({ code: "custom", message: error });
  });

  return z.strictObject({
    queries: z
      .array(query)
      .min(1)
      .max(MAX_CARD_QUERIES)
      .describe(
        "Independent selections in input order; each has its own continuations",
      ),
  });
}

export const toolInputSchemas = {
  context: batchSchema("context", querySchemas.context),
  find: batchSchema("find", querySchemas.find),
  cycles: batchSchema("cycles", querySchemas.cycles),
  dead: batchSchema("dead", querySchemas.dead),
  map: batchSchema("map", querySchemas.map),
  review: batchSchema("review", querySchemas.review),
};

export type ToolName = keyof typeof toolInputSchemas;

export type CardInput<Name extends ToolName> = z.output<
  (typeof toolInputSchemas)[Name]
>;

export type CardQuery<Name extends ToolName> =
  CardInput<Name>["queries"][number];

const inputValidators: {
  [Name in ToolName]: z.ZodType<CardInput<Name>>;
} = toolInputSchemas;

function parseCardInput<Data>(schema: z.ZodType<Data>, args: unknown) {
  const result = schema.safeParse(args);

  if (result.success) return { success: true as const, data: result.data };

  const issue = result.error.issues[0];

  const location = issue.path.reduce<string>(
    (path, key) =>
      typeof key === "number"
        ? `${path}[${key}]`
        : path
          ? `${path}.${String(key)}`
          : String(key),
    "",
  );

  return {
    success: false as const,
    error: `invalid-input: ${location ? `${location}: ` : ""}${issue.message}`,
  };
}

export function validateCardInput<Name extends ToolName>(
  name: Name,
  args: unknown,
) {
  return parseCardInput(inputValidators[name], args);
}
