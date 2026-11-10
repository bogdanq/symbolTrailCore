/** Проверка непрерывности клиентской цепочки и чтение переносимого продолжения. */
import { parseMcpCall } from "../../src/mcp-graph/cli/parse-call.ts";

const DELIVERY_SUMMARY =
  /^delivery · total (\d+) · start (\d+) · shown (\d+) · remaining (\d+) · (partial|complete) · [^\n]*\n/;

export type Progress = { offset: number; total?: number };

export function requireCondition(
  condition: unknown,
  message: string,
): asserts condition {
  if (!condition) throw new Error(message);
}

function nextQuery(footer: string): Record<string, unknown> {
  requireCondition(footer.startsWith("page "), "Missing delivery continuation");

  const parsed = parseMcpCall(footer.slice(5));

  requireCondition(
    !("error" in parsed),
    `Invalid delivery continuation: ${footer}`,
  );

  const queries = parsed.args.queries;

  requireCondition(
    Array.isArray(queries) && queries.length === 1,
    "A delivery continuation must select exactly one query",
  );

  const query: unknown = queries[0];

  requireCondition(
    query !== null && typeof query === "object" && !Array.isArray(query),
    "Invalid delivery continuation query",
  );

  const result = query as Record<string, unknown>;

  requireCondition(
    typeof result.more === "string" && result.more.startsWith("page:3."),
    "Expected a delivery cursor",
  );

  return result;
}

export function readReply(text: string, progress: Progress) {
  requireCondition(
    !/^(?:invalid-input|view-changed|response-too-large):/m.test(text),
    `Delivery failed: ${text.slice(0, 500)}`,
  );

  if (!text.startsWith("delivery · ")) {
    requireCondition(
      progress.offset === 0,
      "Delivery ended without its final fragment",
    );

    progress.offset = text.length;
    progress.total = text.length;

    return { shown: text.length, complete: true, next: undefined };
  }

  const summary = text.match(DELIVERY_SUMMARY);

  requireCondition(summary, "Malformed delivery summary");

  const total = Number(summary[1]);
  const start = Number(summary[2]);
  const shown = Number(summary[3]);
  const remaining = Number(summary[4]);

  requireCondition(
    [total, start, shown, remaining].every(Number.isSafeInteger),
    "Delivery summary contains an unsafe size",
  );

  requireCondition(
    start === progress.offset,
    "Delivery offset did not advance contiguously",
  );

  requireCondition(shown > 0, "Delivery fragment made no progress");

  requireCondition(
    start + shown + remaining === total,
    "Inconsistent delivery sizes",
  );

  requireCondition(
    progress.total === undefined || progress.total === total,
    "Delivery total changed between fragments",
  );

  requireCondition(
    summary[5] === (remaining ? "partial" : "complete"),
    "Delivery completeness disagrees with its remaining size",
  );

  const end = summary[0].length + shown;

  requireCondition(
    end <= text.length,
    "Delivery content is shorter than its shown size",
  );

  const footer = text.slice(end).trim();

  progress.offset = start + shown;
  progress.total = total;

  if (!remaining) {
    requireCondition(
      !footer,
      "Completed delivery contains an unexpected footer",
    );

    return { shown, complete: true, next: undefined };
  }

  return { shown, complete: false, next: nextQuery(footer) };
}

export function responseLength(replies: readonly string[]): number {
  const length = replies.reduce((total, reply) => total + reply.length, 0);

  if (replies.length < 2) return length;

  const headers = replies.reduce(
    (total, _reply, index) => total + `[${index + 1}]\n`.length,
    0,
  );

  return length + headers + (replies.length - 1) * 2;
}
