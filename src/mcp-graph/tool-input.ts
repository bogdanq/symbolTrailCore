/** Общая валидация и MCP-схемы упорядоченных массивов запросов. */
import { z } from "zod";
import {
  ContinuationError,
  readContinuation,
} from "./facts-query/card/shared/continuation.ts";
import { parseMapMore } from "./facts-query/card/map/more.ts";
import {
  hasDeliveryPrefix,
  readDeliveryCursor,
} from "./facts-query/card/shared/delivery/cursor.ts";

const MAX_CARD_QUERIES = 8;

const fileArg = z
  .string()
  .optional()
  .describe("Snapshot-root-relative file ID or absolute path");

const symbolArg = z
  .string()
  .optional()
  .describe("Export or declaration name in the file");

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

const repoArg = z
  .string()
  .optional()
  .describe("Optional snapshot name, not a directory name. Omit when unknown.");

const scopeArg = z
  .enum(["repo"])
  .optional()
  .describe(
    '"repo" selects global snapshot cycles; file/repo filters are ignored',
  );

const moreArg = z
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

const deliveryArg = moreArg.describe(
  "Copy the opaque delivery continuation from page",
);

const querySchemas = {
  callers: z.strictObject({
    file: z
      .string()
      .min(1)
      .regex(/\S/)
      .describe("Snapshot-root-relative file ID or absolute path"),
    symbol: symbolArg.describe("Declaration name or exact indexed symbol"),
    line: lineArg,
    repo: repoArg,
    more: moreArg,
  }),
  callees: z.strictObject({
    file: z
      .string()
      .min(1)
      .regex(/\S/)
      .describe("Snapshot-root-relative file ID or absolute path"),
    symbol: z
      .string()
      .min(1)
      .regex(/\S/)
      .describe("Declaration name or exact indexed symbol"),
    line: lineArg,
    repo: repoArg,
    more: moreArg,
  }),
  find: z.strictObject({
    name: z
      .string()
      .optional()
      .describe("Declaration, call, reference or import name"),
    q: z
      .string()
      .optional()
      .describe(
        "Semantic vector search phrase; empty or missing vectors yields no-semantic",
      ),
    issue: z.string().optional().describe("Issue key such as GRAPH-12"),
    sha: z.string().optional().describe("Full hexadecimal commit SHA"),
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
  shape: z.strictObject({
    name: z
      .string()
      .min(1)
      .regex(/\S/)
      .describe("Recorded call name, not a resolved target declaration"),
    argsCount: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe("Recorded args length; empty recorded args count as 0"),
    object: z
      .string()
      .optional()
      .describe("Exact site.object match when specified"),
    isNew: z.boolean().optional().describe("Filter by isNew when specified"),
    form: z
      .string()
      .optional()
      .describe(
        "Exact recorded form, such as foo(a); truncated headings need the full form; no match returns an empty card",
      ),
    file: fileArg,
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
    prefix: z
      .string()
      .optional()
      .describe("Indexed file/folder prefix relative to the snapshot root"),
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

  if (name === "callers" && !present("file")) return "Укажи file";

  if (name === "callees" && (!present("file") || !present("symbol")))
    return "Укажи file и symbol";

  if (name === "shape" && !present("name")) return "Укажи name";

  if (name === "dead" && !present("src")) return "Укажи src";

  if (name === "review" && !args.files) return "Укажи files";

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

  if (
    name === "callers" &&
    !present("symbol") &&
    typeof args.more === "string"
  ) {
    const more = args.more.trim();

    if (more && more !== "all" && !more.startsWith("page:"))
      return "more: a declaration list accepts only all or its supplied page token";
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
  callers: batchSchema("callers", querySchemas.callers),
  callees: batchSchema("callees", querySchemas.callees),
  find: batchSchema("find", querySchemas.find),
  shape: batchSchema("shape", querySchemas.shape),
  cycles: batchSchema("cycles", querySchemas.cycles),
  dead: batchSchema("dead", querySchemas.dead),
  map: batchSchema("map", querySchemas.map),
  review: batchSchema("review", querySchemas.review),
};

export function validateCardInput(
  name: keyof typeof toolInputSchemas,
  args: Record<string, unknown>,
): string | undefined {
  const result = toolInputSchemas[name].safeParse(args);

  if (result.success) return undefined;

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

  return `invalid-input: ${location ? `${location}: ` : ""}${issue.message}`;
}
