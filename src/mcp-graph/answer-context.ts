/** Привязка продолжений к опубликованному индексу и исходному запросу. */
import { createHash } from "node:crypto";
import { formatCardCall } from "./card-call.ts";
import { parseMcpCall } from "./cli/parse-call";
import { asIndex } from "./load";
import type { QuerySource } from "./types";
import { mapSourceOutputLine } from "./source-delivery/output.ts";

const CARD_PROTOCOL_VERSION = 9;

function base(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.keys(args)
      .sort()
      .filter((key) => key !== "more" && args[key] !== undefined)
      .map((key) => [key, args[key]]),
  );
}

export function answerView(
  src: QuerySource,
  name: string,
  args: Record<string, unknown>,
): string {
  const index = asIndex(src);

  return createHash("sha256")
    .update(
      JSON.stringify([
        CARD_PROTOCOL_VERSION,
        index.meta.world ?? index.meta.root,
        index.meta.version ?? "unknown",
        name,
        base(args),
      ]),
    )
    .digest("hex")
    .slice(0, 24);
}

export function restartCard(
  name: string,
  args: Record<string, unknown>,
): string {
  return (
    "view-changed: restart query; do not merge pages\n" +
    `restart ${formatCardCall(name, base(args))}`
  );
}

export function contextualCard(
  name: string,
  args: Record<string, unknown>,
  text: string,
  onPage?: (line: number) => void,
): string {
  if (name === "review" || name === "cycles") return text;

  const lines = text.split("\n").map((value, index) => {
    const command = value.trimStart();

    if (!command.startsWith("more ") && !command.startsWith("next "))
      return value;

    return mapSourceOutputLine(value, (original) => {
      const line = original.trimStart();
      const indent = original.slice(0, original.length - line.length);

      if (line.startsWith("more ")) {
        onPage?.(index);

        return `${indent}page ${formatCardCall(name, {
          ...base(args),
          more: line.slice(5),
        })}`;
      }

      if (!line.startsWith("next ")) return original;

      const parsed = parseMcpCall(line.slice(5));

      if ("error" in parsed) return original;

      const page =
        parsed.tool === name &&
        parsed.args.more !== undefined &&
        !(
          parsed.args.direction !== undefined &&
          args.direction !== parsed.args.direction
        ) &&
        !(args.form === undefined && parsed.args.form !== undefined) &&
        !(args.symbol === undefined && parsed.args.symbol !== undefined);

      if (page) {
        onPage?.(index);

        return `${indent}page ${formatCardCall(name, {
          ...base(args),
          more: parsed.args.more,
        })}`;
      }

      const next = { ...parsed.args };

      if (args.repo !== undefined && next.repo === undefined)
        next.repo = args.repo;

      if (typeof next.more === "string" && next.more.startsWith("page:")) {
        onPage?.(index);

        return `${indent}page ${formatCardCall(parsed.tool, next)}`;
      }

      return `${indent}open ${formatCardCall(parsed.tool, next)}`;
    });
  });

  return lines.join("\n");
}
