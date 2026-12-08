import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.argv[2];

if (!binary)
  throw new Error("Укажите путь к установленному bin/symboltrail.mjs.");

const entry = path.resolve(binary);
const fixture = mkdtempSync(path.join(tmpdir(), "SymbolTrail package smoke "));
const builder = path.join(fixture, "build from here");
const project = path.join(builder, "app");
const reader = path.join(fixture, "read from here");
const dataDir = path.join(fixture, "index files");
const env = { ...process.env, SYMBOLTRAIL_HOME: dataDir, FILEGRAPH_JOBS: "2" };

const find = (name) => `find({ queries: [{ name: "${name}", raw: true }] })`;

delete env.FILEGRAPH_SET;
delete env.FILEGRAPH_REPO;
delete env.FILEGRAPH_ROOTS;

function run(args, cwd = reader) {
  return execFileSync(
    process.execPath,
    [entry, ...args],
    { cwd, env, encoding: "utf8", timeout: 30_000 },
  );
}

async function withServer(args, inspect) {
  const child = spawn(
    process.execPath,
    [entry, ...args],
    { cwd: reader, env },
  );

  const exited = once(child, "exit");
  let output = "";

  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");

    stream.on("data", (text) => {
      output += text;
    });
  }

  async function waitFor(pattern) {
    const deadline = Date.now() + 30_000;

    while (
      Date.now() < deadline &&
      child.exitCode === null &&
      child.signalCode === null
    ) {
      const match = output.match(pattern);

      if (match) return match;

      await delay(50);
    }

    throw new Error(`Не дождались ${pattern}: ${output}`);
  }

  try {
    await inspect(waitFor);
  }

  finally {
    child.kill("SIGTERM");

    const kill = setTimeout(() => child.kill("SIGKILL"), 6000);

    try {
      await exited;
    }

    finally {
      clearTimeout(kill);
    }
  }
}

try {
  mkdirSync(path.join(project, "src"), { recursive: true });
  mkdirSync(reader);

  writeFileSync(
    path.join(project, "src/b.ts"),
    "export function packagedSymbol(): number { return 7; }\n",
  );

  writeFileSync(
    path.join(project, "a.ts"),
    'import { packagedSymbol } from "@fixture/app/b";\nexport const value = packagedSymbol();\n',
  );

  run(["setup", "--project", project, "--agent", "cursor"]);

  const catalogFile = path.join(dataDir, "index-roots.json");
  const catalog = JSON.parse(readFileSync(catalogFile, "utf8"));
  const database = path.join(dataDir, "db/app/index.sqlite");

  assert.deepEqual(catalog, {
    active: "app",
    db: [
      {
        root: "app",
        roots: [
          { name: "app", path: realpathSync(project), sourceRoot: "src" },
        ],
      },
    ],
  });

  assert.ok(!existsSync(database));

  catalog.db[0].roots[0].alias = "@fixture/app";
  const editedCatalog = JSON.stringify(catalog);
  writeFileSync(catalogFile, editedCatalog);

  run(["setup", "--agent", "cursor"]);
  assert.equal(readFileSync(catalogFile, "utf8"), editedCatalog);

  run(["index"]);
  assert.ok(existsSync(database));

  assert.match(
    run(["query", find("packagedSymbol")]),
    /src\/b\.ts[^\n]+decl packagedSymbol/,
  );

  assert.match(
    run([
      "query",
      'context({ queries: [{ file: "src/b.ts", symbol: "packagedSymbol", direction: "incoming" }] })',
    ]),
    /^incoming 2 files=1\n a\.ts\n  1:\d+ import packagedSymbol[^\n]*\n  2:\d+ call packagedSymbol\b/m,
  );

  const config = JSON.parse(
    readFileSync(path.join(reader, ".cursor/mcp.json"), "utf8"),
  );

  assert.equal(config.mcpServers.SymbolTrail.env.SYMBOLTRAIL_HOME, dataDir);

  assert.ok(
    existsSync(path.join(reader, ".cursor/skills/symboltrail-help/SKILL.md")),
  );

  assert.ok(!existsSync(path.join(reader, "openspec")));

  run(["setup", "--agent", "cursor", "--openspec"]);
  assert.ok(existsSync(path.join(reader, "openspec/config.yaml")));

  assert.ok(
    existsSync(
      path.join(reader, "openspec/schemas/graph-spec/templates/proposal.md"),
    ),
  );

  const transport = new StdioClientTransport(config.mcpServers.SymbolTrail);
  const client = new Client({ name: "package-smoke", version: "1" });

  try {
    await client.connect(transport);

    const result = await client.callTool({
      name: "find",
      arguments: { queries: [{ name: "packagedSymbol", raw: true }] },
    });

    assert.match(JSON.stringify(result), /src\/b\.ts[^\n]+decl packagedSymbol/);
  }

  finally {
    await client.close();
  }

  await withServer(["ui", "--port", "0"], async (waitFor) => {
    const [, base] = await waitFor(
      /SymbolTrail UI: (http:\/\/127\.0\.0\.1:\d+)/,
    );

    const worlds = await fetch(`${base}/api/worlds`);
    assert.ok(worlds.ok);
    assert.match(await worlds.text(), /"app"/);

    const source = await fetch(
      `${base}/api/w/app/source?repo=app&file=src/b.ts`,
    );

    assert.ok(source.ok);
    assert.match(await source.text(), /export function packagedSymbol/);

    const file = await fetch(`${base}/w/app/r/app/f/src/b.ts`);
    assert.ok(file.ok);
    const html = await file.text();
    const asset = html.match(/src="(\/assets\/[^\"]+)"/);
    assert.ok(asset);
    assert.ok((await fetch(new URL(asset[1], base))).ok);
  });

  await withServer(["watch"], async (waitFor) => {
    const ready = "\\[watch\\] ready app";
    await waitFor(new RegExp(ready));

    writeFileSync(
      path.join(project, "changed.js"),
      "export const watchedSymbol = 3;\n",
    );

    await waitFor(new RegExp(`${ready}[\\s\\S]*${ready}`));

    assert.match(
      run(["query", find("watchedSymbol")]),
      /changed\.js[^\n]+decl watchedSymbol/,
    );
  });

  console.log(
    "Из установленного пакета проверены index, query, setup, MCP, UI и watch.",
  );
}

finally {
  rmSync(fixture, { recursive: true, force: true });
}
