import assert from "node:assert/strict";
import { extractFacts } from "../../code-index/lang/index.ts";
import { parseMcpCall } from "../cli/parse-call.ts";
import { runCardTool } from "../dispatch.ts";
import { project } from "../facts-query/card/fixture.ts";
import type { QuerySource } from "../types.ts";

export const PAYLOAD_CHARS = 64 * 1024;

export const QUERY = {
  file: "a.js",
  symbol: "selected",
  direction: "outgoing",
};

type Request = { tool: string; args: Record<string, unknown> };

export function sourceCode(call = ""): string {
  return [
    "function selected() {",
    ...(call ? [`  ${call}`] : []),
    `  return '${"x".repeat(PAYLOAD_CHARS)}BODY_END_A';`,
    "}",
    "// OUTSIDE_A",
  ].join("\n");
}

export function graphFromSources(
  root: string,
  sources: Record<string, string>,
) {
  const files = Object.fromEntries(
    Object.entries(sources).map(([file, code]) => [
      file,
      { absPath: `${root}/${file}`, facts: extractFacts(code, file).facts },
    ]),
  );

  const declarations = new Map(
    Object.entries(files).flatMap(([file, { facts }]) =>
      facts
        .filter((fact) => fact.role === "decl")
        .map((fact) => [fact.name, { file, symbol: fact.symbol }] as const),
    ),
  );

  for (const { facts } of Object.values(files)) {
    for (const fact of facts) {
      if (fact.role === "call") fact.origin = declarations.get(fact.name);
    }
  }

  const graph = project(files, root);

  graph.meta.version = "prepared-fixture";

  return graph;
}

export function part(text: string) {
  assert.ok(text.length <= 16_000, String(text.length));

  assert.doesNotMatch(
    text,
    /^(?:view-changed|invalid-input|response-too-large):/m,
  );

  const summary = text.match(
    /^delivery · total (\d+) · start (\d+) · shown (\d+) · remaining (\d+)[^\n]*\n/,
  );

  assert.ok(summary, text.slice(0, 300));

  const total = Number(summary[1]);
  const start = Number(summary[2]);
  const shown = Number(summary[3]);
  const remaining = Number(summary[4]);
  const body = text.slice(summary[0].length, summary[0].length + shown);
  const footer = text.slice(summary[0].length + shown).trim();

  assert.ok(shown > 0);
  assert.equal(start + shown + remaining, total);
  assert.equal(body.length, shown);

  if (!remaining) {
    assert.equal(footer, "");

    return { start, body, next: undefined };
  }

  assert.ok(footer.startsWith("page "), footer);

  const next = parseMcpCall(footer.slice(5));

  assert.ok(!("error" in next), footer);

  return { start, body, next };
}

export function initial(
  graph: QuerySource,
  query: Record<string, unknown> = QUERY,
) {
  return runCardTool(
    graph,
    "context",
    { queries: [query] },
  );
}

export function replay(graph: QuerySource, request: Request) {
  return runCardTool(
    graph,
    request.tool,
    request.args,
  );
}

export async function drain(graph: QuerySource, first: string) {
  let reply = first;
  let text = "";
  let pages = 0;
  let offset: number | undefined;

  for (;;) {
    const fragment = part(reply);

    assert.equal(fragment.start, offset ?? fragment.start);

    text += fragment.body;
    offset = fragment.start + fragment.body.length;
    pages++;

    assert.ok(pages < 100);

    if (!fragment.next) return { text, pages };

    reply = await replay(graph, fragment.next);
  }
}
