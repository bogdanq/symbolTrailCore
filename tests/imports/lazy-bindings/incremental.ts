import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { persistRoot } from "../../../src/code-index/run/pipeline";
import { buildSnapshotWork } from "../../../src/code-index/run/snapshot";
import { graphFromMaps, indexFromMaps } from "../../../src/mcp-graph/load";
import {
  openIndex,
  readFactsMap,
  readFileSkeleton,
  readParsedFiles,
} from "../../../src/sqlite/store";
import {
  fixtureFiles,
  declaration,
  assertLocalBinding,
  assertCallers,
} from "./support.ts";

describe("lazy component incremental persistence", () => {
  for (const extension of ["js", "jsx", "tsx"]) {
    it(`refreshes unchanged lazy bindings after default export and target removal (${extension})`, async () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-incremental-"));
      const dbPath = path.join(root, "index.sqlite");
      const db = openIndex(dbPath);
      const applicationFile = `app.${extension}`;
      const componentFile = `component.${extension}`;
      const componentPath = path.join(root, componentFile);

      const application = `import { lazy } from "react";
const Page = lazy(() => import("./component.${extension}"));
export function App() { return <Page />; }`;

      try {
        for (const [file, code] of Object.entries(
          fixtureFiles({
            [applicationFile]: application,
            [componentFile]:
              "export default function Component() { return null; }",
          }),
        )) {
          fs.writeFileSync(path.join(root, file), code);
        }

        const publish = async (name?: string) => {
          const work = await buildSnapshotWork({
            path: root,
            name: "app",
            dbPath,
          });

          await persistRoot(
            db,
            "app",
            root,
            work.fileMap,
            null,
            { path: root },
            undefined,
            work.factsMap,
            {
              git: work.git,
              quiet: work.quiet,
              plan: work.plan ?? undefined,
              syntax: work.syntax,
            },
          );

          const restored = readFactsMap(db, "app");
          const facts = restored[applicationFile]!.facts;
          const literal = `"./component.${extension}"`;
          const start = application.indexOf(literal);
          const parsed = readParsedFiles(db, "app").get(applicationFile);

          assert.ok(parsed, "the unchanged application retains its raw parse");

          const descriptor = parsed.imports.find(
            (imported) => imported.loaderResult,
          )?.loaderResult;

          assert.ok(descriptor);
          assert.equal(descriptor.start, start);
          assert.equal(descriptor.end, start + literal.length);
          assert.equal(descriptor.name, literal);

          assert.deepEqual(descriptor.factory, {
            name: "lazy",
            start: application.indexOf("lazy("),
          });

          assert.equal(descriptor.bindingEnd, application.indexOf(";\nexport"));

          assert.ok(
            parsed.facts.some(
              (fact) =>
                fact.role === "ref" &&
                fact.name_start === start &&
                fact.origin === undefined,
            ),
          );

          const component = name
            ? declaration(
                restored,
                componentFile,
                name,
              )
            : undefined;

          assertLocalBinding(
            restored,
            applicationFile,
            "Page",
            component
              ? { file: componentFile, symbol: component.symbol }
              : undefined,
          );

          assert.equal(
            fs.readFileSync(path.join(root, applicationFile), "utf8"),
            application,
          );

          const reference = facts.find(
            (fact) => fact.role === "ref" && fact.name_start === start,
          );

          assert.ok(
            reference,
            "the import reference survives unresolved targets",
          );

          if (name && component) {
            assert.deepEqual(reference.origin, {
              file: componentFile,
              symbol: component.symbol,
            });

            const graph = graphFromMaps(
              readFileSkeleton(db, "app"),
              {},
              { root },
              { repo: "app" },
            );

            graph.sql = { db, repo: "app" };
            const index = indexFromMaps([graph], { root });
            index.db = db;
            index.dbPath = dbPath;

            assertCallers(
              index,
              componentFile,
              name,
              ["Page"],
            );
          }

          else {
            assert.equal(reference.origin?.symbol, undefined);
            assert.notEqual(reference.originResolution?.target, "declaration");
          }

          return db
            .prepare("SELECT id FROM fact WHERE file = ? ORDER BY id")
            .all(applicationFile);
        };

        const rows = await publish("Component");

        fs.writeFileSync(
          componentPath,
          "export function Component() { return null; }",
        );

        assert.deepEqual(await publish(), rows);

        fs.writeFileSync(
          componentPath,
          "export default function Restored() { return null; }",
        );

        assert.deepEqual(await publish("Restored"), rows);
        fs.unlinkSync(componentPath);
        assert.deepEqual(await publish(), rows);

        fs.writeFileSync(
          componentPath,
          "export default function Final() { return null; }",
        );

        assert.deepEqual(await publish("Final"), rows);
      }

      finally {
        db.close();
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }
});
