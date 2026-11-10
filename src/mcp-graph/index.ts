/** Восемь карточек SymbolTrail. Консоль — cli/. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { toolInputSchemas } from "./tool-input";
import { runCardToolLoaded } from "./dispatch";

const server = new McpServer({
  name: "SymbolTrail",
  version: "9.1.0",
});

function textResult(text: string) {
  return {
    content: [{ type: "text" as const, text }],
  };
}

async function cardResult(name: string, args: Record<string, unknown>) {
  const out = await runCardToolLoaded(name, args);

  if (typeof out === "string") {
    const result = textResult(out);

    return /^(invalid-input|response-too-large|review-error):/m.test(out)
      ? { ...result, isError: true }
      : result;
  }

  return { ...textResult(out.error), isError: true };
}

server.registerTool(
  "callers",
  {
    description:
      "Consumers of a declaration, or file declarations when symbol is omitted. Returns a text card, not JSON. Continue with more from the card.",
    inputSchema: toolInputSchemas.callers,
  },
  async (args) => cardResult("callers", args as Record<string, unknown>),
);

server.registerTool(
  "callees",
  {
    description:
      "Calls made by a function body: signature header, outgoing calls and indexed definition addresses. Definition kinds distinguish parameters from function implementations. Returns a text card, not JSON.",
    inputSchema: toolInputSchemas.callees,
  },
  async (args) => cardResult("callees", args as Record<string, unknown>),
);

server.registerTool(
  "find",
  {
    description:
      "Locate code by name, semantic vector query q, issue, sha or file+line. One hit opens its card; multiple hits return a list. Returns text, not JSON.",
    inputSchema: toolInputSchemas.find,
  },
  async (args) => cardResult("find", args as Record<string, unknown>),
);

server.registerTool(
  "shape",
  {
    description:
      "Recorded calls by name: summary, forms and sites grouped by file. Copy page to continue remaining places across forms or within the selected form. argsCount 0 matches empty recorded args. Returns text, not JSON.",
    inputSchema: toolInputSchemas.shape,
  },
  async (args) => cardResult("shape", args as Record<string, unknown>),
);

server.registerTool(
  "cycles",
  {
    description:
      'Import cycles as a.js → b.js edges. scope: "repo" selects cycles between snapshots. Returns text, not JSON.',
    inputSchema: toolInputSchemas.cycles,
  },
  async (args) => cardResult("cycles", args as Record<string, unknown>),
);

server.registerTool(
  "dead",
  {
    description:
      "Dead-code candidates: a catalog without symbol, or live/dead status and counts with file+symbol. Returns text, not JSON.",
    inputSchema: toolInputSchemas.dead,
  },
  async (args) => cardResult("dead", args as Record<string, unknown>),
);

server.registerTool(
  "review",
  {
    description:
      "Git diff HEAD with external sites of changed or deleted declarations. Each query's files share one review scope. Pointers guide source verification. Reuse the returned diff instead of reading it again.",
    inputSchema: toolInputSchemas.review,
  },
  async (args) => cardResult("review", args as Record<string, unknown>),
);

server.registerTool(
  "map",
  {
    description:
      "Inspect an area by folder prefix or semantic vector query q. Returns an overview of doors, import/reexport neighbors, inside and git hotspots as a text card. Copy a supplied page call to continue only its section in the same area; open selects the first door. Complete counts overview rows, not runtime paths.",
    inputSchema: toolInputSchemas.map,
  },
  async (args) => cardResult("map", args as Record<string, unknown>),
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error(
    "SymbolTrail MCP: callers / callees / find / shape / cycles / dead / review / map",
  );
}

main().catch(console.error);
