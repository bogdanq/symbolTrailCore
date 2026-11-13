/** Восемь карточек SymbolTrail. Консоль — cli/. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { toolInputSchemas } from "./tool-input";
import { runCardToolLoaded } from "./dispatch";
import { SourceDeliverySession } from "./source-delivery/session.ts";

const sourceSession = new SourceDeliverySession();

const server = new McpServer({
  name: "SymbolTrail",
  version: "9.2.0",
});

function textResult(text: string) {
  return {
    content: [{ type: "text" as const, text }],
  };
}

async function cardResult(name: string, args: Record<string, unknown>) {
  const out = await runCardToolLoaded(
    name,
    args,
    sourceSession,
  );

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
      "Indexed consumers of an identified declaration: calls and non-call uses, with enclosing source when available. Use for declaration-specific usages and use-site behavior. Without symbol, lists file declarations. Text card; follow supplied continuations.",
    inputSchema: toolInputSchemas.callers,
  },
  async (args) => cardResult("callers", args as Record<string, unknown>),
);

server.registerTool(
  "callees",
  {
    description:
      "Outgoing indexed calls of a selected declaration, with target addresses and available source bodies for the declaration and targets. Parameters, types and bindings are not runtime implementation proof. Text card; follow supplied continuations.",
    inputSchema: toolInputSchemas.callees,
  },
  async (args) => cardResult("callees", args as Record<string, unknown>),
);

server.registerTool(
  "find",
  {
    description:
      "Find indexed locations by name, semantic q, issue, sha or file+line. Returns locations or an automatically opened callers card of consumers. Use to locate code, not to request a declaration body. Text card; follow the returned format.",
    inputSchema: toolInputSchemas.find,
  },
  async (args) => cardResult("find", args as Record<string, unknown>),
);

server.registerTool(
  "shape",
  {
    description:
      "Name/form inventory of recorded calls, not consumers of one resolved declaration. Includes site snippets, no enclosing bodies. Use callers for declaration-specific usages. argsCount counts recorded args entries, not runtime arity. Text card; follow supplied continuations.",
    inputSchema: toolInputSchemas.shape,
  },
  async (args) => cardResult("shape", args as Record<string, unknown>),
);

server.registerTool(
  "cycles",
  {
    description:
      'File import/reexport cycle edges; file selects its entire strongly connected component. scope: "repo" reports global cross-snapshot cycles without applying file/repo filters. Text card; follow supplied content continuations.',
    inputSchema: toolInputSchemas.cycles,
  },
  async (args) => cardResult("cycles", args as Record<string, unknown>),
);

server.registerTool(
  "dead",
  {
    description:
      "Unused-code candidates in an indexed file or folder. Returns a text card.",
    inputSchema: toolInputSchemas.dead,
  },
  async (args) => cardResult("dead", args as Record<string, unknown>),
);

server.registerTool(
  "review",
  {
    description:
      "Git diff HEAD plus external usage pointers and available source context. Each query's files share one review scope. Untracked files are absent; this is evidence, not a review verdict. Reuse the supplied diff and follow supplied continuations.",
    inputSchema: toolInputSchemas.review,
  },
  async (args) => cardResult("review", args as Record<string, unknown>),
);

server.registerTool(
  "map",
  {
    description:
      "Area overview by snapshot-relative prefix or semantic q: production call targets from outside/inside the area, import/reexport neighbors, and Git hotspots. Not a complete declaration inventory; no source bodies. Text card; continue each required section separately.",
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
