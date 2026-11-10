import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { serialize } from "node:v8";
import { libCards } from "../src/code-index/fact-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import { persistRoot } from "../src/code-index/run/pipeline/index.ts";
import {
  buildSnapshotWork,
  stampCrossRepoOnWorks,
  type SnapshotWork,
} from "../src/code-index/run/snapshot/index.ts";
import {
  openIndex,
  readParsedFiles,
  readRepo,
  type IndexDb,
  type RepoSnapshot,
} from "../src/sqlite/store.ts";

function git(root: string, args: string[]): void {
  execFileSync(
    "git",
    args,
    { cwd: root, stdio: "ignore" },
  );
}

for (const extension of ["js", "ts"]) {
  it(`retains a file discovered after the initial scan in deferred syntax, exports, facts and Git (${extension})`, async () => {
    const host = fs.mkdtempSync(path.join(os.tmpdir(), "deferred-late-file-"));
    const root = path.join(host, "repo");
    const lateId = `late.${extension}`;
    const initialId = `index.${extension}`;
    fs.mkdirSync(root);

    const commit = (message: string) => {
      execFileSync(
        "git",
        [
          "-c",
          "user.name=Автор 😀",
          "-c",
          "user.email=late@example.test",
          "-c",
          "commit.gpgsign=false",
          "commit",
          "-m",
          message,
        ],
        {
          cwd: root,
          stdio: "ignore",
          env: {
            ...process.env,
            GIT_AUTHOR_DATE: "2026-01-02T03:04:05+00:00",
            GIT_COMMITTER_DATE: "2026-01-02T03:04:05+00:00",
          },
        },
      );
    };

    fs.writeFileSync(
      path.join(root, initialId),
      'import { late } from "./late";\nexport function first() { return late(); }\n',
    );

    git(root, ["init"]);
    git(root, ["add", initialId]);
    commit("GRAPH-1 initial");

    const initialHead = execFileSync(
      "git",
      ["rev-parse", "HEAD"],
      {
        cwd: root,
        encoding: "utf8",
      },
    ).trim();

    const works: SnapshotWork[] = [];

    const databases = ["ordinary", "deferred"].map((name) =>
      openIndex(path.join(host, `${name}.sqlite`)),
    );

    try {
      for (const [mode, db] of databases.entries()) {
        git(root, ["reset", "--hard", initialHead]);
        let added = false;

        const work = await buildSnapshotWork({
          path: root,
          name: "late-root",
          deferTypes: true,
          deferFacts: mode === 1,
          issue: { re: "\\b(GRAPH-\\d+)\\b", url: "mock://issues/{id}" },
          onParse: (done, total) => {
            if (added || done !== total) return;

            assert.equal(
              total,
              1,
              "the initial scan must contain only index",
            );

            added = true;

            fs.writeFileSync(
              path.join(root, lateId),
              'export function late() { return "поздний 😀"; }\n',
            );

            git(root, ["add", lateId]);
            commit("GRAPH-2 late file");
          },
        });

        assert.equal(added, true);

        assert.deepEqual(
          Object.keys(work.syntax ?? {}).sort(),
          [initialId, lateId].sort(),
        );

        assert.ok(
          work.syntax?.[lateId]?.facts.some((fact) => fact.name === "late"),
        );

        assert.equal(work.fileMap[lateId]!.exports.late?.file, lateId);

        const declaration = Object.values(work.git.gitMap.decl_lines).find(
          (row) => row.file === lateId,
        );

        assert.ok(declaration, "late file must contribute Git declarations");

        assert.ok(
          Object.values(work.git.gitMap.sha_points).some((points) =>
            points.some(
              (point) =>
                point.file === lateId && point.symbol === declaration.symbol,
            ),
          ),
        );

        if (mode === 1) assert.deepEqual(work.factsMap, {});

        stampCrossRepoOnWorks(
          [work],
          [createJavascriptPack(root)],
          undefined,
          db,
        );

        assert.ok(
          work.factsMap[lateId]?.facts.some((fact) => fact.name === "late"),
        );

        const call = work.factsMap[initialId]!.facts.find(
          (fact) => fact.role === "call" && fact.name === "late",
        );

        assert.equal(call?.origin?.file, lateId);
        assert.equal(call?.origin?.symbol, declaration.symbol);
        works.push(work);
      }

      assert.deepEqual(works[1]!.syntax, works[0]!.syntax);
      assert.deepEqual(works[1]!.fileMap, works[0]!.fileMap);
      assert.deepEqual(works[1]!.factsMap, works[0]!.factsMap);
      assert.deepEqual(works[1]!.git, works[0]!.git);
    }

    finally {
      for (const db of databases) db.close();

      fs.rmSync(host, { recursive: true, force: true });
    }
  });
}

function comparable(snapshot: RepoSnapshot) {
  return {
    ...snapshot,
    meta: { root: snapshot.meta.root, headSha: snapshot.meta.headSha },
  };
}

for (const extension of ["js", "ts"]) {
  it(`defers only cold facts and preserves world, library, Git and SQLite results (${extension})`, async () => {
    const host = fs.mkdtempSync(path.join(os.tmpdir(), "deferred-facts-"));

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
      "export function pick(value: string): string;\nexport function pick(value: number): number;\n",
    );

    for (const root of roots) {
      fs.mkdirSync(root.path);

      fs.writeFileSync(
        path.join(root.path, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            types: [],
            allowJs: true,
            checkJs: true,
            module: "node16",
            moduleResolution: "node16",
            paths: { "lib/*": ["../lib/*"] },
          },
          include: [`*.${extension}`],
        }),
      );
    }

    const signatures =
      extension === "ts"
        ? "run(value: string): string;\nrun(value: number): number;\n"
        : "";

    const argument = extension === "ts" ? "value: string | number" : "value";

    fs.writeFileSync(
      path.join(roots[0]!.path, `index.${extension}`),
      `// Привет 😀\nexport class Base {\n${signatures}run(${argument}) { return value; }\n}\nexport class Derived extends Base {\n${signatures}run(${argument}) { return value; }\n}\nexport const Alias = Derived;\nexport function factory() { return new Alias(); }\n`,
    );

    const application = path.join(roots[1]!.path, `index.${extension}`);

    const applicationSource = [
      'import { factory, Alias } from "lib/index";',
      'import { pick } from "typed-lib";',
      'export const run = () => pick(factory().run("строка 😀"));',
      "export const other = () => new Alias().run(1);",
      "",
    ].join("\n");

    fs.writeFileSync(application, applicationSource);

    fs.writeFileSync(
      path.join(roots[1]!.path, `stable.${extension}`),
      'import { pick } from "typed-lib";\nexport const stable = () => pick("stable");\n',
    );

    git(host, ["init"]);
    git(host, ["add", "lib", "app"]);

    git(host, [
      "-c",
      "user.name=Автор 😀",
      "-c",
      "user.email=deferred@example.test",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "GRAPH-1 initial",
    ]);

    const databasePaths = ["ordinary", "deferred"].map((name) =>
      path.join(host, `${name}.sqlite`),
    );

    const databases = databasePaths.map((file) => openIndex(file));

    const packs = roots.map((root) => createJavascriptPack(root.path));

    const collect = async (mode: number, deferTypes = true) => {
      const works: SnapshotWork[] = [];

      for (const root of roots) {
        works.push(
          structuredClone(
            await buildSnapshotWork({
              ...root,
              dbPath: databasePaths[mode],
              deferTypes,
              deferFacts: mode === 1,
              issue: { re: "\\b(GRAPH-\\d+)\\b", url: "mock://issues/{id}" },
            }),
          ),
        );
      }

      return works;
    };

    const publish = async (db: IndexDb, works: SnapshotWork[]) => {
      const syntax = works.map((work) => structuredClone(work.syntax));

      stampCrossRepoOnWorks(
        works,
        packs,
        undefined,
        db,
      );

      for (const [index, parsed] of syntax.entries()) {
        if (parsed !== undefined)
          assert.deepEqual(works[index]!.syntax, parsed);
      }

      for (const [index, work] of works.entries()) {
        await persistRoot(
          db,
          work.name,
          work.path,
          work.fileMap,
          null,
          roots[index]!,
          work.pkg,
          work.factsMap,
          {
            plan: work.plan ?? undefined,
            quiet: work.quiet,
            git: work.git,
            syntax: work.syntax,
            configuration: work.configuration,
          },
        );
      }
    };

    const verifyStored = () => {
      for (const root of roots) {
        assert.deepEqual(
          comparable(readRepo(databases[0]!, root.name)!),
          comparable(readRepo(databases[1]!, root.name)!),
        );

        assert.deepEqual(
          readParsedFiles(databases[0]!, root.name),
          readParsedFiles(databases[1]!, root.name),
        );
      }
    };

    try {
      const ordinary = await collect(0);
      const deferred = await collect(1);

      for (const [index, work] of deferred.entries()) {
        assert.equal(work.plan, null);
        assert.deepEqual(work.factsMap, {});
        assert.equal(work.libs, undefined);
        assert.deepEqual(work.syntax, ordinary[index]!.syntax);
        assert.deepEqual(work.git, ordinary[index]!.git);

        assert.ok(
          serialize(work).byteLength < serialize(ordinary[index]).byteLength,
        );

        assert.ok(Object.keys(ordinary[index]!.factsMap).length > 0);
      }

      await publish(databases[0]!, ordinary);
      await publish(databases[1]!, deferred);
      assert.ok(libCards(deferred[1]!.factsMap).length > 0);
      verifyStored();

      fs.writeFileSync(
        application,
        `${applicationSource}export function added() { return 2; }\n`,
      );

      const ordinaryDelta = await collect(0);
      const deferredDelta = await collect(1);
      assert.ok(deferredDelta[1]!.plan);
      assert.ok(Object.keys(deferredDelta[1]!.factsMap).length > 0);
      assert.deepEqual(deferredDelta[1]!.factsMap, ordinaryDelta[1]!.factsMap);
      await publish(databases[0]!, ordinaryDelta);
      await publish(databases[1]!, deferredDelta);
      verifyStored();
    }

    finally {
      for (const db of databases) db.close();

      fs.rmSync(host, { recursive: true, force: true });
    }
  });
}
