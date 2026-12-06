#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const entries = new Set(["index", "watch", "query", "mcp", "ui"]);

function help() {
  console.log(`SymbolTrail

  symboltrail setup [--project <путь>] [--agent <клиент>] [--openspec]
  symboltrail index [<путь> ...] [--blame] [--vectors]
  symboltrail watch [<путь> ...] [--blame] [--vectors]
  symboltrail query '<вызов>'
  symboltrail mcp
  symboltrail ui [--port <порт>]

  SYMBOLTRAIL_HOME — папка index-roots.json и баз, по умолчанию ~/.SymbolTrail.
  FILEGRAPH_SET — имя набора, по умолчанию используется active из каталога.`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);

  if (
    !command ||
    command === "--help" ||
    command === "-h" ||
    (["index", "watch", "mcp", "ui"].includes(command) &&
      args.includes("--help"))
  ) {
    help();

    return;
  }

  if (command === "--version" || command === "-v") {
    const manifest = new URL("../package.json", import.meta.url);
    console.log(JSON.parse(readFileSync(manifest, "utf8")).version);

    return;
  }

  process.env.SYMBOLTRAIL_HOME = path.resolve(
    process.env.SYMBOLTRAIL_HOME?.trim() ||
      path.join(homedir(), ".SymbolTrail"),
  );

  if (command === "setup") {
    const { runSetup } = await import("../setup/index.mjs");
    await runSetup(args, fileURLToPath(import.meta.url));

    return;
  }

  if (!entries.has(command))
    throw new Error(`Неизвестная команда: ${command}. См. --help.`);

  const file = new URL(`../dist/${command}.mjs`, import.meta.url);

  process.argv.splice(
    1,
    2,
    fileURLToPath(file),
  );

  await import(file.href);
}

main().catch((error) => {
  console.error(
    `symboltrail: ${error instanceof Error ? error.message : String(error)}`,
  );

  process.exitCode = 1;
});
