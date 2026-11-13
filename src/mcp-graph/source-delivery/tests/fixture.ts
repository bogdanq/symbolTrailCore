import assert from "node:assert/strict";
import { runCardTool } from "../../dispatch.ts";
import { withFiles } from "../../facts-query/card/fixture.ts";
import { graphFromSources, part } from "../../prepared-delivery/fixture.ts";
import type { QuerySource } from "../../types.ts";
import { SourceDeliverySession } from "../session.ts";

export const PARENT = [
  "function a() {}",
  "function b() {}",
  "const parent = () => {",
  "  a();",
  "  b();",
  "  return 'PARENT_BODY';",
  "};",
].join("\n");

type Request = { tool: string; args: Record<string, unknown> };

export function nextRequest(text: string): Request {
  const next = part(text).next;
  assert.ok(next, text.slice(-500));

  return next;
}

async function finish(
  first: string,
  replay: (next: Request) => Promise<string>,
) {
  let response = first;
  let output = "";

  for (let page = 0; page < 100; page++) {
    const fragment = part(response);
    output += fragment.body;

    if (!fragment.next) return output;

    response = await replay(fragment.next);
  }

  throw new Error("delivery did not finish");
}

export function sourceClient(
  graph: QuerySource,
  session = new SourceDeliverySession(),
) {
  const replay = (next: Request) =>
    runCardTool(
      graph,
      next.tool,
      next.args,
      session,
    );

  return {
    session,
    replay,
    request: (tool: string, ...queries: Record<string, unknown>[]) =>
      replay({ tool, args: { queries } }),
    finish: (first: string) => finish(first, replay),
  };
}

export function withSourceSession<T>(
  sources: Record<string, string>,
  run: (
    fixture: {
      root: string;
      absolute: Record<string, string>;
      graph: ReturnType<typeof graphFromSources>;
    } & ReturnType<typeof sourceClient>,
  ) => T,
): T {
  return withFiles(sources, (root, absolute) => {
    const graph = graphFromSources(root, sources);

    return run({ root, absolute, graph, ...sourceClient(graph) });
  });
}
