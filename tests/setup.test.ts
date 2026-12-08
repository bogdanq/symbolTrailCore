import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import { parse as parseJson } from "jsonc-parser";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "setup/index.mjs");

function projectFixture() {
  return realpathSync(
    mkdtempSync(path.join(os.tmpdir(), "SymbolTrail setup project ")),
  );
}

function run(project: string, args: string[] = []) {
  return spawnSync(
    process.execPath,
    [cli, "--project", project, ...args],
    {
      cwd: os.tmpdir(),
      encoding: "utf8",
      timeout: 30_000,
    },
  );
}

function write(project: string, relative: string, content: string) {
  const file = path.join(project, relative);

  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function text(project: string, relative: string) {
  return readFileSync(path.join(project, relative), "utf8");
}

function files(directory: string): string[] {
  if (!existsSync(directory)) return [];

  return readdirSync(directory, { withFileTypes: true }).flatMap((item) => {
    const file = path.join(directory, item.name);

    return item.isDirectory() ? files(file) : [file];
  });
}

it("installs project skills and all MCP configs, then makes no changes on repeat", () => {
  const project = projectFixture();

  try {
    const first = run(project);

    assert.equal(
      first.status,
      0,
      first.stderr,
    );

    assert.doesNotMatch(first.stdout, /SymbolTrail MCP:/);

    for (const agent of ["cursor", "codex", "gigacode"]) {
      for (const skill of ["graph-orchestrator", "graph-bugfix"]) {
        assert.equal(
          text(project, `.${agent}/skills/${skill}/SKILL.md`),
          text(root, `.SymbolTrail/skills/${skill}/SKILL.md`),
        );
      }
    }

    assert.equal(
      text(
        project,
        ".cursor/skills/graph-orchestrator/references/cards/find.md",
      ),
      text(
        root,
        ".SymbolTrail/skills/graph-orchestrator/references/cards/find.md",
      ),
    );

    const cursor = JSON.parse(text(project, ".cursor/mcp.json"));
    const codex = parseToml(text(project, ".codex/config.toml"));
    const giga = JSON.parse(text(project, ".gigacode/settings.json"));

    assert(!existsSync(path.join(project, ".gigacode/settingss.json")));

    assert.deepEqual(
      JSON.parse(JSON.stringify(codex.mcp_servers)),
      cursor.mcpServers,
    );

    assert.deepEqual(giga.mcpServers, cursor.mcpServers);
    assert.equal(cursor.mcpServers.SymbolTrail.command, "node");
    assert.equal(cursor.mcpServers.SymbolTrail.cwd, root);
    assert.equal(cursor.mcpServers.graph, undefined);

    assert.equal(
      cursor.mcpServers.SymbolTrail.args.at(-1),
      path.join(root, "src/mcp-graph/index.ts"),
    );

    const before = files(project).map((file) => [
      file,
      readFileSync(file, "utf8"),
    ]);

    const second = run(project);

    assert.equal(
      second.status,
      0,
      second.stderr,
    );

    assert.deepEqual(
      files(project).map((file) => [file, readFileSync(file, "utf8")]),
      before,
    );

    assert(!existsSync(path.join(project, ".SymbolTrail/setup-backups")));
    assert(!existsSync(path.join(project, ".agents")));
    assert(!existsSync(path.join(project, "src")));
    assert(!existsSync(path.join(project, "node_modules")));
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("migrates legacy MCP names for every client and keeps existing connection options", () => {
  const agents = [
    { name: "cursor", file: ".cursor/mcp.json", toml: false },
    { name: "codex", file: ".codex/config.toml", toml: true },
    { name: "gigacode", file: ".gigacode/settings.json", toml: false },
  ];

  for (const agent of agents) {
    for (const hasCurrent of [false, true]) {
      const project = projectFixture();
      const key = agent.toml ? "mcp_servers" : "mcpServers";

      const servers = {
        graph: {
          command: "legacy-server",
          enabled: false,
          startup_timeout_sec: 42,
          env: { SOURCE: "legacy" },
        },
        graphify: { command: "unrelated-server" },
        ...(hasCurrent
          ? {
              SymbolTrail: {
                command: "previous-server",
                enabled: true,
                env: { SOURCE: "current" },
              },
            }
          : {}),
      };

      const config = { theme: "dark", [key]: servers };

      const original = agent.toml
        ? stringifyToml(config)
        : JSON.stringify(
            config,
            null,
            2,
          );

      try {
        write(
          project,
          agent.file,
          original,
        );

        const result = run(project, ["--agent", agent.name]);

        assert.equal(
          result.status,
          0,
          result.stderr,
        );

        const updated = text(project, agent.file);

        const parsed = agent.toml ? parseToml(updated) : JSON.parse(updated);
        const installed = parsed[key].SymbolTrail;

        assert.equal(parsed.theme, "dark");
        assert.equal(parsed[key].graph, undefined);
        assert.equal(parsed[key].graphify.command, "unrelated-server");
        assert.equal(installed.command, "node");
        assert.equal(installed.cwd, root);

        assert.equal(
          installed.args.at(-1),
          path.join(root, "src/mcp-graph/index.ts"),
        );

        assert.equal(installed.enabled, hasCurrent);
        assert.equal(installed.startup_timeout_sec, 42);
        assert.equal(installed.env.SOURCE, hasCurrent ? "current" : "legacy");

        const backups = files(path.join(project, ".SymbolTrail/setup-backups"));
        const repeated = run(project, ["--agent", agent.name]);

        assert.equal(
          repeated.status,
          0,
          repeated.stderr,
        );

        assert.equal(text(project, agent.file), updated);

        assert.deepEqual(
          files(path.join(project, ".SymbolTrail/setup-backups")),
          backups,
        );
      }

      finally {
        rmSync(project, { recursive: true, force: true });
      }
    }
  }
});

it("creates Cursor skills or adds graph skills alongside existing skills", () => {
  for (const existing of [false, true]) {
    const project = projectFixture();

    try {
      if (existing) {
        write(
          project,
          ".cursor/skills/my-skill/SKILL.md",
          "мой существующий скилл",
        );
      }

      const result = run(project, ["--agent", "cursor"]);

      assert.equal(
        result.status,
        0,
        result.stderr,
      );

      for (const skill of ["graph-orchestrator", "graph-bugfix"]) {
        assert.equal(
          text(project, `.cursor/skills/${skill}/SKILL.md`),
          text(root, `.SymbolTrail/skills/${skill}/SKILL.md`),
        );
      }

      if (existing) {
        assert.equal(
          text(project, ".cursor/skills/my-skill/SKILL.md"),
          "мой существующий скилл",
        );
      }

      assert(!existsSync(path.join(project, ".agents")));
      assert(!existsSync(path.join(project, ".codex")));
      assert(!existsSync(path.join(project, ".gigacode")));
    }

    finally {
      rmSync(project, { recursive: true, force: true });
    }
  }
});

it("uses an explicit shared skills directory once for multiple agents", () => {
  const project = projectFixture();

  try {
    const args = ["--agent", "all", "--skills-dir", ".team/skills"];
    const result = run(project, args);

    assert.equal(
      result.status,
      0,
      result.stderr,
    );

    for (const skill of ["graph-orchestrator", "graph-bugfix"]) {
      assert.equal(
        text(project, `.team/skills/${skill}/SKILL.md`),
        text(root, `.SymbolTrail/skills/${skill}/SKILL.md`),
      );
    }

    assert(!existsSync(path.join(project, ".cursor/skills")));
    assert(!existsSync(path.join(project, ".codex/skills")));
    assert(!existsSync(path.join(project, ".gigacode/skills")));
    const repeated = run(project, args);

    assert.equal(
      repeated.status,
      0,
      repeated.stderr,
    );

    assert(!existsSync(path.join(project, ".SymbolTrail/setup-backups")));
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("keeps JSONC comments and other servers, backing up changed skills and configs", () => {
  const project = projectFixture();

  const original = `{
  // пользовательская настройка
  "theme": "dark",
  "mcpServers": {
    "other": { "command": "other-server" },
    "graph": { "command": "old-server" },
  },
}\n`;

  try {
    write(
      project,
      ".cursor/mcp.json",
      original,
    );

    write(
      project,
      ".cursor/skills/graph-bugfix/SKILL.md",
      "моя версия",
    );

    const result = run(project);

    assert.equal(
      result.status,
      0,
      result.stderr,
    );

    const updated = text(project, ".cursor/mcp.json");

    const parsed = parseJson(
      updated,
      [],
      { allowTrailingComma: true },
    );

    assert.match(updated, /\/\/ пользовательская настройка/);
    assert.equal(parsed.theme, "dark");
    assert.equal(parsed.mcpServers.other.command, "other-server");
    assert.equal(parsed.mcpServers.SymbolTrail.command, "node");
    assert.equal(parsed.mcpServers.graph, undefined);
    assert(!existsSync(path.join(project, ".codex")));
    assert(!existsSync(path.join(project, ".gigacode")));
    const backups = files(path.join(project, ".SymbolTrail/setup-backups"));

    assert.equal(backups.length, 2);
    assert(backups.some((file) => readFileSync(file, "utf8") === original));
    assert(backups.some((file) => readFileSync(file, "utf8") === "моя версия"));

    assert.equal(
      text(project, ".cursor/skills/graph-bugfix/SKILL.md"),
      text(root, ".SymbolTrail/skills/graph-bugfix/SKILL.md"),
    );
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("preserves TOML settingss and unrelated servers including quoted names", () => {
  const project = projectFixture();

  const original = `# исходная настройка
model = "custom-model"
large_integer = 9007199254740993
[mcp_servers."another.server"]
command = "another"
[mcp_servers.graph]
command = "old"
`;

  try {
    write(
      project,
      ".codex/config.toml",
      original,
    );

    const result = run(project, ["--agent", "codex"]);

    assert.equal(
      result.status,
      0,
      result.stderr,
    );

    const config = parseToml(text(project, ".codex/config.toml"), {
      integersAsBigInt: "asNeeded",
    });

    assert.equal(config.model, "custom-model");
    assert.equal(config.large_integer, BigInt("9007199254740993"));
    const servers = config.mcp_servers as Record<string, { command: string }>;

    assert.equal(servers.SymbolTrail?.command, "node");
    assert.equal(servers.graph, undefined);

    assert.deepEqual(
      { ...(config.mcp_servers as Record<string, object>)["another.server"] },
      { command: "another" },
    );

    const backups = files(path.join(project, ".SymbolTrail/setup-backups"));

    assert.equal(backups.length, 1);
    assert.equal(readFileSync(backups[0]!, "utf8"), original);
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("updates GigaCode settings.json mcpServers while preserving existing settingss", () => {
  const project = projectFixture();

  const original = `{
  "theme": "dark",
  "mcpServers": {
    "other": { "command": "other-server" }
  }
}\n`;

  try {
    write(
      project,
      ".gigacode/settings.json",
      original,
    );

    const result = run(project, ["--agent", "gigacode"]);

    assert.equal(
      result.status,
      0,
      result.stderr,
    );

    const updated = text(project, ".gigacode/settings.json");
    const config = JSON.parse(updated);

    assert.equal(config.theme, "dark");
    assert.equal(config.mcpServers.other.command, "other-server");
    assert.equal(config.mcpServers.SymbolTrail?.command, "node");
    assert.equal(config.mcpServers.SymbolTrail.cwd, root);
    assert(!existsSync(path.join(project, ".gigacode/settingss.json")));
    const backups = files(path.join(project, ".SymbolTrail/setup-backups"));

    assert.equal(backups.length, 1);
    assert.equal(readFileSync(backups[0]!, "utf8"), original);
    const repeated = run(project, ["--agent", "gigacode"]);

    assert.equal(
      repeated.status,
      0,
      repeated.stderr,
    );

    assert.equal(text(project, ".gigacode/settings.json"), updated);

    assert.deepEqual(
      files(path.join(project, ".SymbolTrail/setup-backups")),
      backups,
    );
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("rejects invalid configurations before writing any skills or other configs", () => {
  for (const [relative, invalid] of [
    [".codex/config.toml", "[broken"],
    [".gigacode/settings.json", '{"mcpServers": [],}'],
    [".cursor/mcp.json", '{"mcpServers":'],
  ]) {
    const project = projectFixture();

    try {
      write(
        project,
        relative!,
        invalid!,
      );

      const result = run(project, ["--agent", "all"]);

      assert.equal(result.status, 1);
      assert.equal(text(project, relative!), invalid);
      assert.equal(files(project).length, 1);
    }

    finally {
      rmSync(project, { recursive: true, force: true });
    }
  }
});

it("rejects unknown agents and skills paths outside the selected project", () => {
  const project = projectFixture();

  try {
    for (const args of [
      ["--agent", "unknown"],
      ["--agent"],
      ["--skills-dir", "../outside"],
      ["--skills-dir", os.tmpdir()],
      ["--skills-dir", "."],
      ["--unknown"],
      ["--ui"],
      ["--skip-install"],
    ]) {
      const result = run(project, args);

      assert.equal(
        result.status,
        1,
        result.stdout,
      );

      assert.deepEqual(readdirSync(project), []);
    }
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("does not follow project skills links to a directory outside the project", () => {
  const project = projectFixture();
  const outside = projectFixture();

  try {
    symlinkSync(
      outside,
      path.join(project, ".agents"),
      "dir",
    );

    const result = run(project, ["--skills-dir", ".agents/skills"]);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Путь выходит за пределы проекта/);
    assert.deepEqual(readdirSync(outside), []);
    assert.deepEqual(readdirSync(project), [".agents"]);
  }

  finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

it("configures a project without invoking npm or starting the MCP server", () => {
  const clone = projectFixture();
  const project = projectFixture();

  try {
    write(
      clone,
      "package.json",
      '{"type":"module"}\n',
    );

    cpSync(
      path.join(root, "setup"),
      path.join(clone, "setup"),
      { recursive: true },
    );

    cpSync(
      path.join(root, ".SymbolTrail/skills"),
      path.join(clone, ".SymbolTrail/skills"),
      { recursive: true },
    );

    cpSync(
      path.join(root, "openspec"),
      path.join(clone, "openspec"),
      {
        recursive: true,
      },
    );

    symlinkSync(
      path.join(root, "node_modules"),
      path.join(clone, "node_modules"),
      "dir",
    );

    const serverStarts = path.join(clone, "server-started");

    write(
      clone,
      "src/mcp-graph/index.ts",
      `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(serverStarts)}, "started");
throw new Error("setup не должен запускать MCP-сервер");
`,
    );

    const npmCli = path.join(clone, "test-npm.cjs");
    const npmCalls = path.join(clone, "npm-calls.jsonl");

    writeFileSync(
      npmCli,
      `require("node:fs").appendFileSync(${JSON.stringify(npmCalls)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
    );

    const result = spawnSync(
      process.execPath,
      [
        path.join(clone, "setup/index.mjs"),
        "--project",
        project,
        "--agent",
        "gigacode",
      ],
      {
        cwd: project,
        encoding: "utf8",
        timeout: 30_000,
        env: { ...process.env, npm_execpath: npmCli },
      },
    );

    assert(!existsSync(npmCalls), "setup не должен запускать npm");
    assert(!existsSync(serverStarts), "setup не должен запускать MCP-сервер");

    assert.equal(
      result.status,
      0,
      result.stderr,
    );

    assert(!existsSync(path.join(clone, ".codex")));
    const config = JSON.parse(text(project, ".gigacode/settings.json"));

    assert.equal(config.mcpServers.SymbolTrail.cwd, clone);
  }

  finally {
    rmSync(clone, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  }
});
