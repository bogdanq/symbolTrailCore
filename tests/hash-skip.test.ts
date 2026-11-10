/** Пайплайн hash-skip: второй прогон не трогает стабильный файл; соседний import / HEAD. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { buildFileGraph } from "../src/code-index/file-graph";
import { buildSnapshotWork } from "../src/code-index/run/snapshot";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import { persistRoot } from "../src/code-index/run/pipeline/index.ts";
import { openIndex, readRepo } from "../src/sqlite/store.ts";

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
}

async function withGitRepo(run: (root: string, dbPath: string) => void | Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hash-skip-"));
  const dbPath = path.join(root, "index.sqlite");
  try {
    git(root, ["init"]);
    git(root, ["config", "user.email", "t@t"]);
    git(root, ["config", "user.name", "t"]);
    fs.writeFileSync(path.join(root, "a.js"), "export function foo() { return 1; }\n");
    fs.writeFileSync(
      path.join(root, "b.js"),
      'import { foo } from "./a.js";\nexport function bar() { return foo(); }\n',
    );
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "GRAPH-1 init"]);
    await run(root, dbPath);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

describe("pipeline hash-skip", () => {
  it("stable file keeps fact rows; import change updates edge; HEAD move blame only dirty files", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);
      try {
        const pack = createJavascriptPack(root);
        const first = buildFileGraph(root, pack);
        await persistRoot(db, "app", root, first.fileMap, null, {
          path: root,
          name: "app",
        });

        const factA = db
          .prepare("SELECT id FROM fact WHERE repo = ? AND file = ? ORDER BY id")
          .all("app", "a.js") as { id: number }[];
        const chunkA = db
          .prepare("SELECT id FROM chunk WHERE repo = ? AND file = ? ORDER BY id")
          .all("app", "a.js") as { id: number }[];
        const blameA = db
          .prepare(
            "SELECT start, end, sha FROM blame WHERE repo = ? AND file = ? ORDER BY start",
          )
          .all("app", "a.js") as { start: number; end: number; sha: string }[];
        assert.ok(factA.length >= 1);
        assert.ok(chunkA.length >= 1);
        assert.ok(blameA.length >= 1);

        fs.writeFileSync(
          path.join(root, "b.js"),
          'import { foo } from "./a.js";\nexport function bar() { return foo() + 1; }\n',
        );
        git(root, ["add", "b.js"]);
        git(root, ["commit", "-m", "GRAPH-2 touch b"]);

        const second = buildFileGraph(root, pack);
        await persistRoot(db, "app", root, second.fileMap, null, {
          path: root,
          name: "app",
        });

        const factA2 = db
          .prepare("SELECT id FROM fact WHERE repo = ? AND file = ? ORDER BY id")
          .all("app", "a.js") as { id: number }[];
        const chunkA2 = db
          .prepare("SELECT id FROM chunk WHERE repo = ? AND file = ? ORDER BY id")
          .all("app", "a.js") as { id: number }[];
        assert.deepEqual(
          factA2.map((r) => r.id),
          factA.map((r) => r.id),
        );
        assert.deepEqual(
          chunkA2.map((r) => r.id),
          chunkA.map((r) => r.id),
        );

        const snap = readRepo(db, "app");
        assert.equal(snap?.fileMap["b.js"]?.out[0]?.to, "a.js");

        const blameA2 = db
          .prepare(
            "SELECT start, end, sha FROM blame WHERE repo = ? AND file = ? ORDER BY start",
          )
          .all("app", "a.js") as { start: number; end: number; sha: string }[];
        assert.deepEqual(blameA2, blameA);

        const blameB = db
          .prepare("SELECT sha FROM blame WHERE repo = ? AND file = ?")
          .all("app", "b.js") as { sha: string }[];
        assert.ok(blameB.length >= 1);
        assert.ok(blameB.some((r) => r.sha !== blameA[0]?.sha));
      } finally {
        db.close();
      }
    });
  });

  it("unlink drops the file and its sha_points; importer edge no longer points at it", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);
      try {
        const pack = createJavascriptPack(root);
        const first = buildFileGraph(root, pack);
        await persistRoot(db, "app", root, first.fileMap, null, {
          path: root,
          name: "app",
        });

        const factB = db
          .prepare("SELECT id FROM fact WHERE repo = ? AND file = ? ORDER BY id")
          .all("app", "b.js") as { id: number }[];
        const pointsA = db
          .prepare("SELECT sha FROM sha_point WHERE repo = ? AND file = ?")
          .all("app", "a.js") as { sha: string }[];
        assert.ok(factB.length >= 1);
        assert.ok(pointsA.length >= 1);

        fs.unlinkSync(path.join(root, "a.js"));
        const second = buildFileGraph(root, pack);
        await persistRoot(db, "app", root, second.fileMap, null, {
          path: root,
          name: "app",
        });

        const fileA = db
          .prepare("SELECT id FROM file WHERE repo = ? AND id = ?")
          .all("app", "a.js");
        const factA = db
          .prepare("SELECT id FROM fact WHERE repo = ? AND file = ?")
          .all("app", "a.js");
        const chunkA = db
          .prepare("SELECT id FROM chunk WHERE repo = ? AND file = ?")
          .all("app", "a.js");
        const blameA = db
          .prepare("SELECT sha FROM blame WHERE repo = ? AND file = ?")
          .all("app", "a.js");
        const pointsA2 = db
          .prepare("SELECT sha FROM sha_point WHERE repo = ? AND file = ?")
          .all("app", "a.js");
        assert.deepEqual(fileA, []);
        assert.deepEqual(factA, []);
        assert.deepEqual(chunkA, []);
        assert.deepEqual(blameA, []);
        assert.deepEqual(pointsA2, []);

        const factB2 = db
          .prepare("SELECT id FROM fact WHERE repo = ? AND file = ? ORDER BY id")
          .all("app", "b.js") as { id: number }[];
        assert.deepEqual(
          factB2.map((r) => r.id),
          factB.map((r) => r.id),
        );

        const snap = readRepo(db, "app");
        const outs = snap?.fileMap["b.js"]?.out ?? [];
        assert.equal(
          outs.some((edge) => edge.to === "a.js"),
          false,
        );
      } finally {
        db.close();
      }
    });
  });

  it("amend with the same blob rewrites blame to the new HEAD", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);
      try {
        const pack = createJavascriptPack(root);
        const first = buildFileGraph(root, pack);
        await persistRoot(db, "app", root, first.fileMap, null, {
          path: root,
          name: "app",
        });

        const factA = db
          .prepare("SELECT id FROM fact WHERE repo = ? AND file = ? ORDER BY id")
          .all("app", "a.js") as { id: number }[];
        const chunkA = db
          .prepare("SELECT id FROM chunk WHERE repo = ? AND file = ? ORDER BY id")
          .all("app", "a.js") as { id: number }[];
        const oldSha = git(root, ["rev-parse", "HEAD"]).trim();
        assert.ok(factA.length >= 1);
        assert.ok(chunkA.length >= 1);

        git(root, ["commit", "--amend", "-m", "GRAPH-1 amended"]);
        const newSha = git(root, ["rev-parse", "HEAD"]).trim();
        assert.notEqual(newSha, oldSha);

        const second = buildFileGraph(root, pack);
        await persistRoot(db, "app", root, second.fileMap, null, {
          path: root,
          name: "app",
        });

        const factA2 = db
          .prepare("SELECT id FROM fact WHERE repo = ? AND file = ? ORDER BY id")
          .all("app", "a.js") as { id: number }[];
        const chunkA2 = db
          .prepare("SELECT id FROM chunk WHERE repo = ? AND file = ? ORDER BY id")
          .all("app", "a.js") as { id: number }[];
        assert.deepEqual(
          factA2.map((r) => r.id),
          factA.map((r) => r.id),
        );
        assert.deepEqual(
          chunkA2.map((r) => r.id),
          chunkA.map((r) => r.id),
        );

        const blameA = db
          .prepare("SELECT sha FROM blame WHERE repo = ? AND file = ?")
          .all("app", "a.js") as { sha: string }[];
        assert.ok(blameA.length >= 1);
        assert.ok(blameA.every((row) => row.sha === newSha));
        const oldLeft = db
          .prepare("SELECT sha FROM blame WHERE repo = ? AND sha = ?")
          .all("app", oldSha);
        assert.deepEqual(oldLeft, []);
      } finally {
        db.close();
      }
    });
  });

  it("snapshot process blames only the dirty file; missing db blames every id", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);
      try {
        const pack = createJavascriptPack(root);
        const first = buildFileGraph(root, pack);
        await persistRoot(db, "app", root, first.fileMap, null, {
          path: root,
          name: "app",
        });
      } finally {
        db.close();
      }

      fs.writeFileSync(
        path.join(root, "b.js"),
        'import { foo } from "./a.js";\nexport function bar() { return foo() + 1; }\n',
      );
      git(root, ["add", "b.js"]);
      git(root, ["commit", "-m", "GRAPH-2 touch b"]);

      const work = await buildSnapshotWork({ path: root, name: "app", dbPath });
      const factsA = work.factsMap["a.js"]?.facts ?? [];
      assert.ok(factsA.some((fact) => fact.role === "decl" && fact.name === "foo"));
      assert.equal(work.git.gitMap.blame["a.js"], undefined);
      assert.ok((work.git.gitMap.blame["b.js"] ?? []).length >= 1);

      const fresh = await buildSnapshotWork({
        path: root,
        name: "app",
        dbPath: path.join(root, "missing.sqlite"),
      });
      assert.ok((fresh.git.gitMap.blame["a.js"] ?? []).length >= 1);
      assert.ok((fresh.git.gitMap.blame["b.js"] ?? []).length >= 1);
    });
  });

  it("clean second snapshot does not parse and keeps fact rows", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        await writeSnapshot(db, root, dbPath);
        const factA = factIds(db, "a.js");
        const chunkA = chunkIds(db, "a.js");

        assert.ok(factA.length >= 1);
        const second = await writeSnapshot(db, root, dbPath);

        assert.equal(second.phases.parseMs, 0);
        assert.equal(second.quiet, true);
        assert.deepEqual(second.factsMap, {});
        assert.deepEqual(factIds(db, "a.js"), factA);
        assert.deepEqual(chunkIds(db, "a.js"), chunkA);

        const headRow = db
          .prepare("SELECT head_sha FROM repo WHERE name = ?")
          .get("app") as { head_sha: string };

        assert.equal(headRow.head_sha, git(root, ["rev-parse", "HEAD"]).trim());
      } finally {
        db.close();
      }
    });
  });

  it("empty commit updates head_sha and does not read facts", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        await writeSnapshot(db, root, dbPath);
        const factA = factIds(db, "a.js");
        const blameA = blameRows(db, "a.js");

        git(root, ["commit", "--allow-empty", "-m", "GRAPH-1 empty"]);
        const head = git(root, ["rev-parse", "HEAD"]).trim();
        const second = await writeSnapshot(db, root, dbPath);

        assert.equal(second.quiet, true);
        assert.deepEqual(second.factsMap, {});
        assert.equal(second.phases.parseMs, 0);
        assert.deepEqual(factIds(db, "a.js"), factA);
        assert.deepEqual(blameRows(db, "a.js"), blameA);

        const headRow = db
          .prepare("SELECT head_sha FROM repo WHERE name = ?")
          .get("app") as { head_sha: string };

        assert.equal(headRow.head_sha, head);
      } finally {
        db.close();
      }
    });
  });

  it("uncommitted edit parses only that file and leaves the other blame", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        await writeSnapshot(db, root, dbPath);
        const factA = factIds(db, "a.js");
        const blameA = blameRows(db, "a.js");

        fs.writeFileSync(
          path.join(root, "b.js"),
          'import { foo } from "./a.js";\nexport function bar() { return foo() + 1; }\n',
        );
        let total = -1;
        await writeSnapshot(db, root, dbPath, (_done, next) => {
          total = next;
        });

        assert.equal(total, 1);
        assert.deepEqual(factIds(db, "a.js"), factA);
        assert.deepEqual(blameRows(db, "a.js"), blameA);
      } finally {
        db.close();
      }
    });
  });

  it("commit of one file rewrites only its blame", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        await writeSnapshot(db, root, dbPath);
        const factA = factIds(db, "a.js");
        const blameA = blameRows(db, "a.js");

        fs.writeFileSync(
          path.join(root, "b.js"),
          'import { foo } from "./a.js";\nexport function bar() { return foo() + 1; }\n',
        );
        git(root, ["add", "b.js"]);
        git(root, ["commit", "-m", "GRAPH-2 touch b"]);
        let total = -1;
        await writeSnapshot(db, root, dbPath, (_done, next) => {
          total = next;
        });

        assert.equal(total, 1);
        assert.deepEqual(factIds(db, "a.js"), factA);
        assert.deepEqual(blameRows(db, "a.js"), blameA);

        const blameB = db
          .prepare("SELECT sha FROM blame WHERE repo = ? AND file = ?")
          .all("app", "b.js") as { sha: string }[];

        assert.ok(blameB.length >= 1);
        assert.ok(blameB.some((row) => row.sha !== blameA[0]?.sha));
      } finally {
        db.close();
      }
    });
  });

  it("amend through the snapshot rewrites blame and does not parse", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        await writeSnapshot(db, root, dbPath);
        const factA = factIds(db, "a.js");
        const chunkA = chunkIds(db, "a.js");
        const oldSha = git(root, ["rev-parse", "HEAD"]).trim();

        git(root, ["commit", "--amend", "-m", "GRAPH-1 amended"]);
        const newSha = git(root, ["rev-parse", "HEAD"]).trim();
        const second = await writeSnapshot(db, root, dbPath);

        assert.notEqual(newSha, oldSha);
        assert.equal(second.phases.parseMs, 0);
        assert.deepEqual(factIds(db, "a.js"), factA);
        assert.deepEqual(chunkIds(db, "a.js"), chunkA);

        const blameA = db
          .prepare("SELECT sha FROM blame WHERE repo = ? AND file = ?")
          .all("app", "a.js") as { sha: string }[];

        assert.ok(blameA.length >= 1);
        assert.ok(blameA.every((row) => row.sha === newSha));
        assert.deepEqual(
          db
            .prepare("SELECT sha FROM blame WHERE repo = ? AND sha = ?")
            .all("app", oldSha),
          [],
        );
      } finally {
        db.close();
      }
    });
  });

  it("git delete drops the file, its rows, and edges that pointed at it", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        await writeSnapshot(db, root, dbPath);
        const factB = factIds(db, "b.js");

        fs.unlinkSync(path.join(root, "a.js"));
        await writeSnapshot(db, root, dbPath);

        assert.deepEqual(
          rows(db, "SELECT id FROM file WHERE repo = ? AND id = ?", "a.js"),
          [],
        );
        assert.deepEqual(
          rows(db, "SELECT id FROM fact WHERE repo = ? AND file = ?", "a.js"),
          [],
        );
        assert.deepEqual(
          rows(db, "SELECT id FROM chunk WHERE repo = ? AND file = ?", "a.js"),
          [],
        );
        assert.deepEqual(
          rows(db, "SELECT sha FROM blame WHERE repo = ? AND file = ?", "a.js"),
          [],
        );
        assert.deepEqual(
          rows(db, "SELECT sha FROM sha_point WHERE repo = ? AND file = ?", "a.js"),
          [],
        );
        assert.deepEqual(factIds(db, "b.js"), factB);

        const snap = readRepo(db, "app");
        const outs = snap?.fileMap["b.js"]?.out ?? [];

        assert.equal(
          outs.some((edge) => edge.to === "a.js"),
          false,
        );
      } finally {
        db.close();
      }
    });
  });

  it("same-bytes rename rebuilds the decl and invalidates its unchanged consumer", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        fs.writeFileSync(
          path.join(root, "a.js"),
          'import { bar } from "./b.js";\nexport function foo() { return bar(); }\n',
        );
        git(root, ["add", "a.js"]);
        git(root, ["commit", "-m", "GRAPH-1 wire"]);
        await writeSnapshot(db, root, dbPath);
        const factB = factIds(db, "b.js");

        git(root, ["mv", "a.js", "c.js"]);
        git(root, ["commit", "-m", "GRAPH-2 rename"]);
        let total = -1;
        await writeSnapshot(db, root, dbPath, (_done, next) => {
          total = next;
        });

        // Неизменённый b.js повторно разрешается из кэша, парсится только новая версия источника.
        assert.equal(total, 1);
        const consumerCall = readRepo(db, "app")?.factsMap["b.js"]?.facts.find(
          (fact) => fact.role === "call" && fact.name === "foo",
        );

        assert.equal(consumerCall?.origin, undefined);
        assert.deepEqual(
          rows(db, "SELECT id FROM file WHERE repo = ? AND id = ?", "a.js"),
          [],
        );
        assert.deepEqual(factIds(db, "b.js"), factB);

        const facts = db
          .prepare(
            "SELECT role, name, symbol, origin_file FROM fact WHERE repo = ? AND file = ?",
          )
          .all("app", "c.js") as {
          role: string;
          name: string;
          symbol: string;
          origin_file: string | null;
        }[];
        const decl = facts.find((fact) => fact.role === "decl" && fact.name === "foo");
        const call = facts.find((fact) => fact.role === "call" && fact.name === "bar");

        assert.ok(decl);
        assert.equal(decl.symbol.startsWith("c.js/"), true);
        assert.equal(call?.origin_file, "b.js");
      } finally {
        db.close();
      }
    });
  });

  for (const extension of ["js", "ts"]) {
    it(`same-bytes ${extension} rename resolves typed method without reparsing its target`, async () => {
      await withGitRepo(async (root, dbPath) => {
        fs.rmSync(path.join(root, "a.js"));
        fs.rmSync(path.join(root, "b.js"));
        const source = `a.${extension}`;
        const target = `b.${extension}`;
        const renamed = `c.${extension}`;

        fs.writeFileSync(
          path.join(root, source),
          `import { C } from "./${target}";\nexport function foo() {\n  const c = new C();\n  return c.m();\n}\n`,
        );
        fs.writeFileSync(
          path.join(root, target),
          "export class C { m() { return 1; } }\n",
        );
        git(root, ["add", "-A"]);
        git(root, ["commit", "-m", "GRAPH-1 typed method"]);
        const db = openIndex(dbPath);

        try {
          await writeSnapshot(db, root, dbPath);
          const before = readRepo(db, "app");
          const method = before?.factsMap[target]?.facts.find(
            (fact) => fact.role === "decl" && fact.name === "m",
          );
          const beforeCall = before?.factsMap[source]?.facts.find(
            (fact) => fact.role === "call" && fact.name === "m",
          );

          assert.ok(method);
          assert.equal(beforeCall?.origin?.symbol, method.symbol);
          const targetIds = factIds(db, target);
          git(root, ["mv", source, renamed]);
          git(root, ["commit", "-m", "GRAPH-2 rename consumer"]);
          let parseTotal = -1;

          await writeSnapshot(db, root, dbPath, (_done, total) => {
            parseTotal = total;
          });

          const after = readRepo(db, "app");
          const call = after?.factsMap[renamed]?.facts.find(
            (fact) => fact.role === "call" && fact.name === "m",
          );

          assert.equal(parseTotal, 1);
          assert.equal(after?.fileMap[source], undefined);
          assert.deepEqual(factIds(db, target), targetIds);
          assert.ok(call?.symbol.startsWith(`${renamed}/`));
          assert.ok(call?.parent?.startsWith(`${renamed}/`));
          assert.deepEqual(call?.origin, { file: target, symbol: method.symbol });
        } finally {
          db.close();
        }
      });
    });
  }

  it("move that edits the import parses the file and does not keep the old facts", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        await writeSnapshot(db, root, dbPath);
        fs.mkdirSync(path.join(root, "nested"));
        fs.writeFileSync(
          path.join(root, "nested", "a.js"),
          'import { bar } from "../b.js";\nexport function foo() { return bar(); }\nexport function moved() { return 2; }\n',
        );
        fs.unlinkSync(path.join(root, "a.js"));
        git(root, ["add", "-A"]);
        git(root, ["commit", "-m", "GRAPH-2 move"]);
        let total = -1;
        await writeSnapshot(db, root, dbPath, (_done, next) => {
          total = next;
        });

        // Неизменённый b.js повторно разрешается из кэша, парсится только новая версия источника.
        assert.equal(total, 1);
        const consumerCall = readRepo(db, "app")?.factsMap["b.js"]?.facts.find(
          (fact) => fact.role === "call" && fact.name === "foo",
        );

        assert.equal(consumerCall?.origin, undefined);
        assert.deepEqual(
          rows(db, "SELECT id FROM file WHERE repo = ? AND id = ?", "a.js"),
          [],
        );

        const facts = db
          .prepare("SELECT role, name, symbol FROM fact WHERE repo = ? AND file = ?")
          .all("app", "nested/a.js") as { role: string; name: string; symbol: string }[];
        const moved = facts.find((fact) => fact.role === "decl" && fact.name === "moved");

        assert.ok(moved);
        assert.equal(moved.symbol.startsWith("nested/a.js/"), true);
      } finally {
        db.close();
      }
    });
  });

  it("missing head sha parses every file and logs the full walk", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        await writeSnapshot(db, root, dbPath);
        db.prepare("UPDATE repo SET head_sha = ? WHERE name = ?").run(
          "0123456789abcdef0123456789abcdef01234567",
          "app",
        );
      } finally {
        db.close();
      }

      const lines: string[] = [];
      const orig = console.log;

      console.log = (...args: unknown[]) => {
        lines.push(args.map((part) => String(part)).join(" "));
      };

      try {
        let total = -1;
        await buildSnapshotWork({
          path: root,
          name: "app",
          dbPath,
          onParse: (_done, next) => {
            total = next;
          },
        });
        assert.equal(total, 2);
        assert.match(lines.join("\n"), /full walk/);
      } finally {
        console.log = orig;
      }
    });
  });

  it("returned rename restores the committed id and drops the intermediate file", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        await writeSnapshot(db, root, dbPath);
        fs.renameSync(path.join(root, "a.js"), path.join(root, "c.js"));
        await writeSnapshot(db, root, dbPath);
        const factB = factIds(db, "b.js");

        assert.deepEqual(
          rows(db, "SELECT id FROM file WHERE repo = ? AND id = ?", "a.js"),
          [],
        );
        fs.renameSync(path.join(root, "c.js"), path.join(root, "a.js"));
        await writeSnapshot(db, root, dbPath);

        const facts = db
          .prepare("SELECT role, name FROM fact WHERE repo = ? AND file = ?")
          .all("app", "a.js") as { role: string; name: string }[];
        const decl = facts.find((fact) => fact.role === "decl" && fact.name === "foo");

        assert.ok(decl);
        assert.equal(
          rows(db, "SELECT id FROM file WHERE repo = ? AND id = ?", "a.js").length,
          1,
        );
        assert.deepEqual(
          rows(db, "SELECT id FROM file WHERE repo = ? AND id = ?", "c.js"),
          [],
        );
        assert.deepEqual(factIds(db, "b.js"), factB);
      } finally {
        db.close();
      }
    });
  });

  it("deleted untracked file drops its file row", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        await writeSnapshot(db, root, dbPath);
        fs.writeFileSync(
          path.join(root, "c.js"),
          "export function qux() { return 1; }\n",
        );
        await writeSnapshot(db, root, dbPath);
        const factB = factIds(db, "b.js");

        assert.equal(
          rows(db, "SELECT id FROM file WHERE repo = ? AND id = ?", "c.js").length,
          1,
        );
        fs.unlinkSync(path.join(root, "c.js"));
        await writeSnapshot(db, root, dbPath);

        assert.deepEqual(
          rows(db, "SELECT id FROM file WHERE repo = ? AND id = ?", "c.js"),
          [],
        );
        assert.deepEqual(factIds(db, "b.js"), factB);
      } finally {
        db.close();
      }
    });
  });

  it("reverted bytes of the same path replace the intermediate content hash", async () => {
    await withGitRepo(async (root, dbPath) => {
      const db = openIndex(dbPath);

      try {
        const source = fs.readFileSync(path.join(root, "a.js"), "utf8");
        await writeSnapshot(db, root, dbPath);
        const hashA = contentHash(db, "a.js");
        const factB = factIds(db, "b.js");

        fs.writeFileSync(
          path.join(root, "a.js"),
          "export function foo() { return 2; }\n",
        );
        await writeSnapshot(db, root, dbPath);
        const mid = contentHash(db, "a.js");

        assert.notEqual(mid, hashA);
        fs.writeFileSync(path.join(root, "a.js"), source);
        let total = -1;
        await writeSnapshot(db, root, dbPath, (_done, next) => {
          total = next;
        });

        // Неизменённый b.js повторно разрешается из кэша, парсится только новая версия источника.
        assert.equal(total, 1);
        assert.equal(contentHash(db, "a.js"), hashA);

        const facts = db
          .prepare("SELECT role, name FROM fact WHERE repo = ? AND file = ?")
          .all("app", "a.js") as { role: string; name: string }[];
        const decl = facts.find((fact) => fact.role === "decl" && fact.name === "foo");

        assert.ok(decl);
        assert.deepEqual(factIds(db, "b.js"), factB);
      } finally {
        db.close();
      }
    });
  });
});

function factIds(db: ReturnType<typeof openIndex>, file: string): number[] {
  return (
    db
      .prepare("SELECT id FROM fact WHERE repo = ? AND file = ? ORDER BY id")
      .all("app", file) as {
      id: number;
    }[]
  ).map((row) => row.id);
}

function chunkIds(db: ReturnType<typeof openIndex>, file: string): number[] {
  return (
    db
      .prepare("SELECT id FROM chunk WHERE repo = ? AND file = ? ORDER BY id")
      .all("app", file) as { id: number }[]
  ).map((row) => row.id);
}

function blameRows(
  db: ReturnType<typeof openIndex>,
  file: string,
): { start: number; end: number; sha: string }[] {
  return db
    .prepare(
      "SELECT start, end, sha FROM blame WHERE repo = ? AND file = ? ORDER BY start",
    )
    .all("app", file) as { start: number; end: number; sha: string }[];
}

function rows(db: ReturnType<typeof openIndex>, sql: string, file: string): unknown[] {
  return db.prepare(sql).all("app", file);
}

function contentHash(db: ReturnType<typeof openIndex>, file: string): string {
  const row = db
    .prepare("SELECT content_hash FROM file WHERE repo = ? AND id = ?")
    .get("app", file) as { content_hash: string };

  return row.content_hash;
}

async function writeSnapshot(
  db: ReturnType<typeof openIndex>,
  root: string,
  dbPath: string,
  onParse?: (done: number, total: number) => void,
) {
  const work = await buildSnapshotWork({
    path: root,
    name: "app",
    dbPath,
    ...(onParse ? { onParse } : {}),
  });

  await persistRoot(
    db,
    "app",
    root,
    work.fileMap,
    null,
    { path: root, name: "app" },
    work.pkg,
    work.factsMap,
    {
      git: work.git,
      ...(work.quiet ? { quiet: true } : {}),
      ...(work.plan ? { plan: work.plan } : {}),
    },
  );

  return work;
}
