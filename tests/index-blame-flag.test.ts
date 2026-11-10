import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  countStoredFiles,
  openIndexRead,
  readFactsMap,
} from "../src/sqlite/store.ts";

type BlameRow = { storage_id: number; start: number; end: number; sha: string };

type DeclLineRow = {
  repo: string;
  symbol: string;
  file: string;
  line_start: number;
  line_end: number;
};

function gitCommands(trace: string): string[][] {
  const commands: string[][] = [];

  for (const line of fs.readFileSync(trace, "utf8").split("\n")) {
    if (!line.trim()) continue;

    const event: unknown = JSON.parse(line);

    if (
      !event ||
      typeof event !== "object" ||
      !("event" in event) ||
      event.event !== "start" ||
      !("argv" in event)
    )
      continue;

    const argv = event.argv;

    if (
      Array.isArray(argv) &&
      argv.every((argument: unknown) => typeof argument === "string")
    )
      commands.push(argv);
  }

  return commands;
}

it(
  "opts in to blame from the CLI, clears only stale history and backfills only missing files",
  { timeout: 60000 },
  (test) => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "index-blame-flag-"),
    );

    test.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const root = path.join(directory, "app");
    const loader = path.resolve("node_modules/tsx/dist/loader.mjs");
    const entry = path.resolve("src/index.ts");
    const trace = path.join(directory, "git-trace.jsonl");
    const database = path.join(directory, ".SymbolTrail/db/app/index.sqlite");

    const environment = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name, value]) =>
          value !== undefined &&
          !name.startsWith("FILEGRAPH_") &&
          !name.startsWith("GIT_"),
      ),
    );

    fs.mkdirSync(root);

    fs.symlinkSync(
      path.resolve("node_modules"),
      path.join(directory, "node_modules"),
      "dir",
    );

    fs.writeFileSync(
      path.join(root, "a.js"),
      'import { target } from "./b.js";\nexport const result = target();\n',
    );

    fs.writeFileSync(
      path.join(root, "b.js"),
      "export function target() {\n  return 1;\n}\n",
    );

    const git = (args: string[]) =>
      execFileSync(
        "git",
        args,
        {
          cwd: root,
          env: { ...environment, GIT_TRACE2_EVENT: "" },
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        },
      ).trim();

    git(["init", "-q"]);
    git(["config", "user.name", "Blame Fixture"]);
    git(["config", "user.email", "blame@example.test"]);
    git(["config", "commit.gpgsign", "false"]);
    git(["add", "."]);
    git(["commit", "-qm", "initial"]);
    const initialSha = git(["rev-parse", "HEAD"]);

    const run = (...flags: string[]) => {
      fs.writeFileSync(trace, "");

      execFileSync(
        process.execPath,
        ["--import", loader, entry, root, ...flags],
        {
          cwd: directory,
          encoding: "utf8",
          timeout: 30000,
          maxBuffer: 8 * 1024 * 1024,
          stdio: ["ignore", "pipe", "pipe"],
          env: {
            ...environment,
            FILEGRAPH_JOBS: "2",
            FILEGRAPH_TSC_JOBS: "2",
            GIT_TRACE2_EVENT: trace,
          },
        },
      );

      return gitCommands(trace);
    };

    const read = () => {
      const db = openIndexRead(database);

      try {
        const blame = (file: string) =>
          db
            .prepare(
              "SELECT rowid AS storage_id, start, end, sha FROM blame WHERE repo = ? AND file = ? ORDER BY start",
            )
            .all("app", file) as BlameRow[];

        const history = Object.fromEntries(
          [
            "commit",
            "blame",
            "decl_line",
            "sha_point",
            "issue",
            "commit_issue",
          ].map((table) => [
            table,
            db
              .prepare(`SELECT * FROM "${table}" WHERE repo = ? ORDER BY rowid`)
              .all("app"),
          ]),
        );

        return {
          files: countStoredFiles(db),
          facts: readFactsMap(db, "app"),
          declarations: db
            .prepare(
              "SELECT repo, symbol, file, line_start, line_end FROM decl_line WHERE repo = ? ORDER BY file, symbol",
            )
            .all("app") as DeclLineRow[],
          a: blame("a.js"),
          b: blame("b.js"),
          history,
        };
      }

      finally {
        db.close();
      }
    };

    const assertDeclarationLines = (state: ReturnType<typeof read>) => {
      const expected: DeclLineRow[] = [];

      for (const [file, group] of Object.entries(state.facts)) {
        const source = fs.readFileSync(path.join(root, file), "utf8");

        for (const fact of group.facts) {
          if (fact.role !== "decl") continue;

          assert.ok(fact.span_start != null && fact.span_end != null);
          const last = Math.max(fact.span_start, fact.span_end - 1);

          expected.push({
            repo: "app",
            symbol: fact.symbol,
            file,
            line_start: source.slice(0, fact.span_start).split("\n").length,
            line_end: source.slice(0, last).split("\n").length,
          });
        }
      }

      expected.sort(
        (left, right) =>
          left.file.localeCompare(right.file) ||
          left.symbol.localeCompare(right.symbol),
      );

      assert.ok(expected.length > 0);
      assert.deepEqual(state.declarations, expected);
    };

    const withoutFlag = run();

    assert.equal(
      withoutFlag.filter((args) => args.includes("blame")).length,
      0,
    );

    const indexed = read();
    assert.equal(indexed.files, 2);
    assertDeclarationLines(indexed);

    assert.equal(
      indexed.declarations.find((row) => row.file === "b.js")?.line_end,
      3,
    );

    assert.ok(
      indexed.facts["a.js"]!.facts.some(
        (fact) =>
          fact.role === "call" &&
          fact.name === "target" &&
          fact.origin?.file === "b.js",
      ),
    );

    assert.deepEqual(indexed.a, []);
    assert.deepEqual(indexed.b, []);

    const backfill = run("--blame");

    const blamedPaths = (commands: string[][]) =>
      commands
        .filter((args) => args.includes("blame"))
        .map((args) => path.basename(args[args.length - 1]!))
        .sort();

    assert.deepEqual(blamedPaths(backfill), ["a.js", "b.js"]);
    const populated = read();
    assert.ok(populated.a.length > 0);
    assert.ok(populated.b.length > 0);
    assert.ok(populated.a.every((row) => row.sha === initialSha));
    assert.deepEqual(populated.facts, indexed.facts);
    assert.deepEqual(populated.history.decl_line, indexed.history.decl_line);

    fs.writeFileSync(
      path.join(root, "b.js"),
      "export function target() {\n\n  return 2;\n}\n",
    );

    git(["add", "b.js"]);
    git(["commit", "-qm", "change b"]);
    const changedSha = git(["rev-parse", "HEAD"]);
    const updateWithoutFlag = run();
    assert.deepEqual(blamedPaths(updateWithoutFlag), []);
    const invalidated = read();
    assertDeclarationLines(invalidated);

    assert.equal(
      invalidated.declarations.find((row) => row.file === "b.js")?.line_end,
      4,
    );

    assert.deepEqual(invalidated.a, populated.a);
    assert.deepEqual(invalidated.b, []);
    assert.equal(invalidated.files, 2);

    const refill = run("--blame");
    assert.deepEqual(blamedPaths(refill), ["b.js"]);
    const refilled = read();
    assert.deepEqual(refilled.a, populated.a);
    assert.ok(refilled.b.length > 0);
    assert.ok(refilled.b.some((row) => row.sha === changedSha));
    assert.deepEqual(refilled.facts, invalidated.facts);
    assert.deepEqual(refilled.history.decl_line, invalidated.history.decl_line);

    const quietCommands = run("--blame");

    assert.equal(
      quietCommands.filter(
        (args) => args.includes("blame") || args.includes("log"),
      ).length,
      0,
    );

    const quiet = read();
    assert.deepEqual(quiet.facts, refilled.facts);
    assert.deepEqual(quiet.a, refilled.a);
    assert.deepEqual(quiet.b, refilled.b);
    assert.deepEqual(quiet.history, refilled.history);
  },
);
