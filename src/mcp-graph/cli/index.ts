/** Консоль: один MCP-вызов → текст карточки. Stdio-сервер — ../index.ts. */
import { cliArgv, runCli } from "./run";

async function main() {
  process.exitCode = await runCli(cliArgv());
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
