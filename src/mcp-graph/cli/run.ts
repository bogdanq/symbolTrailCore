/** One-shot argv / stdin → тот же текст, что tool. Не сервер. */
import { TOOL_NAMES, runCardToolLoaded } from "../dispatch";
import { parseMcpCall } from "./parse-call";
import { SourceDeliverySession } from "../source-delivery/session.ts";

const packaged = process.argv[1]?.endsWith("query.mjs");
const query = packaged ? "symboltrail query" : "npm run mcp:cli --";
const server = packaged ? "symboltrail mcp" : "npm run mcp";

const USAGE = `SymbolTrail MCP CLI, один вызов (тот же текст, что tool):

  ${query} 'callees({ queries: [{ file: "a.js", symbol: "foo" }] })'
  ${query} 'find({ queries: [{ q: "reject empty" }] })'
  ${query} 'find({ queries: [{ name: "foo" }, { name: "bar" }] })'
  ${query} 'cycles({ queries: [{}] })'

stdio-сервер — ${server}. Tools: ${TOOL_NAMES.join(", ")}.
`;

export function cliArgv(argv = process.argv): string[] {
  const script = argv.findIndex((a) =>
    a.replace(/\\/g, "/").includes("mcp-graph/cli"),
  );

  const rest = script >= 0 ? argv.slice(script + 1) : argv.slice(2);

  return rest.filter((a) => a !== "--");
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString("utf-8");
}

export async function runCli(argv: string[]): Promise<number> {
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    process.stderr.write(USAGE);

    return argv.length === 0 ? 1 : 0;
  }

  const raw =
    argv.length === 1 && argv[0] === "-" ? await readStdin() : argv.join(" ");

  const call = parseMcpCall(raw);

  if ("error" in call) {
    process.stdout.write(
      `${JSON.stringify(
        { error: call.error },
        null,
        2,
      )}\n`,
    );

    return 1;
  }

  const text = await runCardToolLoaded(
    call.tool,
    call.args,
    new SourceDeliverySession(),
  );

  const body = typeof text === "string" ? text : text.error;
  process.stdout.write(`${body}\n`);

  return typeof text !== "string" ||
    body.startsWith("Укажи") ||
    body.startsWith("Неизвестный tool") ||
    /^(invalid-input|response-too-large|review-error):/m.test(body)
    ? 1
    : 0;
}
