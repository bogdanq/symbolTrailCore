import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildFactsMaps } from "../src/code-index/fact-graph/index.ts";
import { libCards } from "../src/code-index/fact-graph/index.ts";
import { buildRepoIndex } from "../src/code-index/file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import { persistRoot } from "../src/code-index/run/pipeline/persist.ts";
import {
  buildSnapshotWork,
  stampCrossRepoOnWorks,
} from "../src/code-index/run/snapshot/index.ts";
import {
  openIndex,
  readFactsMap,
  readRepo,
  type RepoSnapshot,
} from "../src/sqlite/store.ts";

function comparable(snapshot: RepoSnapshot) {
  return {
    files: Object.entries(snapshot.fileMap)
      .sort()
      .map(([id, file]) => ({
        id,
        exports: file.exports,
        out: [...file.out].sort((a, b) =>
          JSON.stringify(a).localeCompare(JSON.stringify(b)),
        ),
      })),
    facts: Object.entries(snapshot.factsMap)
      .sort()
      .map(([id, group]) => [
        id,
        group.facts.map((fact) => {
          if (!fact.lib) return fact;

          const card = snapshot.libs?.[fact.lib.i!];
          assert(card, `missing card for ${id}/${fact.name}`);

          return { ...fact, lib: card };
        }),
      ]),
  };
}

for (const transport of ["direct", "clone", "deferred-clone"] as const) {
  it(`preserves library overloads through ${transport}, parent restamping and cached seeds`, async () => {
    const host = fs.mkdtempSync(path.join(os.tmpdir(), "snapshot-libs-"));

    const roots = ["lib", "app"].map((name) => ({
      name,
      path: path.join(host, name),
    }));

    const dependency = path.join(
      host,
      "node_modules",
      "typed-lib",
    );

    fs.mkdirSync(dependency, { recursive: true });

    fs.writeFileSync(
      path.join(dependency, "package.json"),
      JSON.stringify({ name: "typed-lib", types: "index.d.ts" }),
    );

    fs.writeFileSync(
      path.join(dependency, "index.d.ts"),
      [
        "export function pick(value: string): string;",
        "export function pick(value: number): number;",
        "export function other(): boolean;",
      ].join("\n"),
    );

    for (const root of roots) {
      fs.mkdirSync(root.path);

      fs.writeFileSync(
        path.join(root.path, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            types: [],
            module: "node16",
            moduleResolution: "node16",
            paths: { "lib/*": ["../lib/*"] },
          },
          include: ["*.ts"],
        }),
      );
    }

    const put = (repo: number, file: string, code: string) =>
      fs.writeFileSync(path.join(roots[repo]!.path, file), code);

    put(
      0,
      "index.ts",
      "export function value() { return 1; }\n",
    );

    put(
      1,
      "index.ts",
      "import { pick } from 'typed-lib';\nimport { value } from 'lib/index';\nexport const use = () => pick(value());\n",
    );

    put(
      1,
      "stable.ts",
      "import { pick } from 'typed-lib';\nexport const stable = () => pick('stable');\n",
    );

    put(
      1,
      "number.ts",
      "import { pick } from 'typed-lib';\nexport const numeric = () => pick(123);\n",
    );

    const dbPath = path.join(host, "index.sqlite");
    const db = openIndex(dbPath);
    const reference = openIndex(path.join(host, "clean.sqlite"));

    try {
      const write = async () => {
        const works = [];

        for (const root of roots) {
          const input = {
            ...root,
            dbPath,
            deferTypes: transport === "deferred-clone",
          };

          const work = await buildSnapshotWork(input);

          const transported =
            transport === "direct" ? work : structuredClone(work);

          works.push(transported);
          assert.deepEqual(transported.libs, work.libs);
        }

        if (transport === "direct" && !works[1]!.quiet) {
          assert(
            libCards(works[1]!.factsMap).length > 0,
            "direct snapshots must retain library cards before restamping",
          );
        }

        stampCrossRepoOnWorks(
          works,
          roots.map((root) => createJavascriptPack(root.path)),
          undefined,
          db,
        );

        for (const work of works) {
          await persistRoot(
            db,
            work.name,
            work.path,
            work.fileMap,
            null,
            { path: work.path },
            undefined,
            work.factsMap,
            {
              quiet: work.quiet,
              plan: work.plan ?? undefined,
              git: work.git,
              syntax: work.syntax,
            },
          );
        }

        return works;
      };

      const assertClean = async () => {
        const clean = buildRepoIndex(roots, createJavascriptPack);
        const facts = buildFactsMaps(clean.snapshots);

        for (const snap of clean.snapshots) {
          await persistRoot(
            reference,
            snap.name,
            snap.path,
            snap.fileMap,
            null,
            { path: snap.path },
            undefined,
            facts[snap.name],
            { rebuild: true },
          );

          assert.deepEqual(
            comparable(readRepo(db, snap.name)!),
            comparable(readRepo(reference, snap.name)!),
            snap.name,
          );
        }

        const app = readRepo(db, "app")!;

        const stable = app.factsMap["stable.ts"]!.facts.find(
          (fact) => fact.name === "pick" && fact.role === "call",
        )!;

        assert.equal(
          app.libs?.[stable.lib?.i!]?.signature,
          "export function pick(value: string): string",
        );

        const numeric = app.factsMap["number.ts"]!.facts.find(
          (fact) => fact.name === "pick" && fact.role === "call",
        )!;

        assert.equal(
          app.libs?.[numeric.lib?.i!]?.signature,
          "export function pick(value: number): number",
        );

        assert.deepEqual(libCards(readFactsMap(db, "app")), app.libs);

        const seed = readFactsMap(
          db,
          "app",
          { skipFiles: ["index.ts", "number.ts"] },
        );

        assert.deepEqual(libCards(seed), [
          {
            pkg: "typed-lib",
            name: "pick",
            symbol: "index.d.ts/pick().",
          },
          {
            pkg: "typed-lib",
            name: "pick",
            signature: "export function pick(value: string): string",
            symbol: "index.d.ts/pick().",
          },
        ]);

        assert.equal(
          seed["stable.ts"]!.facts.find((fact) => fact.importBinding)?.lib?.i,
          0,
        );

        assert.equal(
          seed["stable.ts"]!.facts.find((fact) => fact.role === "call")?.lib?.i,
          1,
        );
      };

      await write();
      await assertClean();

      const stableRows = db
        .prepare("SELECT * FROM fact WHERE repo = 'app' AND file = 'stable.ts'")
        .all();

      // Неизменённый потребитель расширяется при restamp; его перегрузка берётся из SQLite.
      put(
        0,
        "index.ts",
        "export function value() { return 'changed'; }\n",
      );

      const changed = await write();
      assert(changed[1]!.plan?.resolve?.includes("index.ts"));
      await assertClean();

      // Новая библиотечная карточка и старая перегрузка получают общий реестр индексов.
      put(
        1,
        "index.ts",
        "import { other } from 'typed-lib';\nimport { value } from 'lib/index';\nexport const use = () => other() ? value() : '';\n",
      );

      await write();
      await assertClean();

      assert.deepEqual(
        db
          .prepare(
            "SELECT * FROM fact WHERE repo = 'app' AND file = 'stable.ts'",
          )
          .all(),
        stableRows,
      );

      const quiet = await write();
      assert(quiet.every((work) => work.quiet));
    }

    finally {
      db.close();
      reference.close();
      fs.rmSync(host, { recursive: true, force: true });
    }
  });
}
