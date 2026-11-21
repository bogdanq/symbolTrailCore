import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import type { FactsMap } from "../src/code-index/fact-graph";
import { createJavascriptPack } from "../src/code-index/lang";
import { persistRoot } from "../src/code-index/run/pipeline";
import {
  buildSnapshotWork,
  stampCrossRepoOnWorks,
} from "../src/code-index/run/snapshot";
import { openIndex, readFactsMap } from "../src/sqlite/store.ts";

for (const transport of ["direct", "clone", "deferred-clone"] as const) {
  for (const alias of [undefined, "@app/tools"]) {
    it(`resolves foreign return methods after ${transport} and cached updates (alias=${alias})`, async () => {
      const host = fs.mkdtempSync(path.join(os.tmpdir(), "cross-repo-origin-"));

      const roots = ["lib", "app"].map((name) => ({
        name,
        path: path.join(host, name),
        ...(name === "lib" && alias ? { alias } : {}),
      }));

      for (const root of roots) fs.mkdirSync(root.path);

      fs.writeFileSync(
        path.join(roots[0]!.path, "index.ts"),
        'export * from "./impl.ts";',
      );

      const implementation = path.join(roots[0]!.path, "impl.ts");

      fs.writeFileSync(
        implementation,
        "export function make() { const fzz = () => {}; return { fzz }; }",
      );

      fs.writeFileSync(
        path.join(roots[1]!.path, "index.ts"),
        `import { make } from "${alias ?? "lib"}";\nmake().fzz();`,
      );

      const dbPath = path.join(host, "index.sqlite");
      const db = openIndex(dbPath);

      try {
        const write = async (useDb = true) => {
          const works = [];

          for (const root of roots) {
            const input = {
              ...root,
              ...(useDb ? { dbPath } : {}),
              deferTypes: transport === "deferred-clone",
            };

            const work = await buildSnapshotWork(input);

            works.push(transport === "direct" ? work : structuredClone(work));
          }

          stampCrossRepoOnWorks(
            works,
            roots.map((root) => createJavascriptPack(root.path)),
            undefined,
            useDb ? db : undefined,
          );

          for (const work of works) {
            await persistRoot(
              db,
              work.name,
              work.path,
              work.fileMap,
              null,
              { path: work.path, ...(work.alias ? { alias: work.alias } : {}) },
              work.pkg,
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

        const verify = (name: string) => {
          const maps: Record<string, FactsMap> = Object.fromEntries(
            roots.map((root) => [root.name, readFactsMap(db, root.name)]),
          );

          const decl = maps.lib!["impl.ts"]!.facts.find(
            (fact) => fact.role === "decl" && fact.name === name,
          )!;

          assert.ok(decl, `${name} declaration`);
          const calls = maps.app!["index.ts"]!.facts;

          const method = calls.find(
            (fact) => fact.role === "call" && fact.name === "fzz",
          )!;

          assert.deepEqual(method.origin, {
            repo: "lib",
            file: "impl.ts",
            symbol: decl.symbol,
          });

          assert.equal(method.likely, "imported");

          const make = calls.find(
            (fact) => fact.role === "call" && fact.name === "make",
          )!;

          assert.equal(make.origin?.file, "impl.ts");
          assert.equal(make.origin?.repo, "lib");
          assert.ok(make.origin?.symbol);
        };

        // Без БД тоже должен работать родительский проход после локальных воркеров.
        const first = await write(false);

        assert.equal(first[0]?.alias, alias);
        assert.equal(first[0]?.pkg, alias);

        verify("fzz");

        fs.writeFileSync(
          implementation,
          "export function make() { const replacement = () => {}; return { fzz: replacement }; }",
        );

        const changed = await write();
        assert.equal(changed[1]!.quiet, false);
        verify("replacement");
        const quiet = await write();
        assert.ok(quiet.every((work) => work.quiet));
        assert.equal(quiet[0]?.alias, alias);
        assert.equal(quiet[0]?.pkg, alias);
        verify("replacement");

        if (alias) {
          roots[0]!.alias = "@app/renamed";
          const renamed = await write();

          assert.equal(renamed[0]?.quiet, false);
          assert.equal(renamed[0]?.pkg, "@app/renamed");

          assert.equal(
            readFactsMap(db, "app")["index.ts"]?.facts.find(
              (fact) => fact.role === "call" && fact.name === "fzz",
            )?.origin,
            undefined,
          );

          roots[0]!.alias = alias;
          await write();
          verify("replacement");
        }
      }

      finally {
        db.close();
        fs.rmSync(host, { recursive: true, force: true });
      }
    });
  }
}
