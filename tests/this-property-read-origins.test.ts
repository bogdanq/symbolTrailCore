/** Чтения this и переменной экземпляра сохраняют одинаковую цель значения поля. */
import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { withFixture } from "../src/test/pipeline.ts";
import { buildFileGraph } from "../src/code-index/file-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import {
  buildFactsMap,
  type Fact,
} from "../src/code-index/fact-graph/index.ts";
import { graphFromMaps } from "../src/mcp-graph/load.ts";
import { graphQuery } from "../src/mcp-graph/facts-query/graph/index.ts";
import {
  mapsOf,
  sqlIndex,
} from "../src/mcp-graph/facts-query/card/callers/sql-fixture.ts";
import { openIndex, readFactsMap, writeRepo } from "../src/sqlite/store.ts";

function withGraph(
  extension: string,
  code: string,
  verify: (
    file: string,
    facts: Fact[],
    graph: ReturnType<typeof graphFromMaps>,
    root: string,
  ) => void,
): void {
  const file = `entry.${extension}`;

  withFixture({ [file]: code }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);

    const graph = graphFromMaps(
      fileMap,
      factsMap,
      { root },
    );

    verify(
      file,
      factsMap[file]!.facts,
      graph,
      root,
    );
  });
}

function declaration(facts: Fact[], name: string): Fact {
  const found = facts.find(
    (fact) => fact.role === "decl" && fact.name === name,
  );

  assert.ok(found, `missing declaration ${name}`);

  return found;
}

function siteAt(
  facts: Fact[],
  code: string,
  statement: string,
  name = "run",
): Fact {
  const start = code.indexOf(statement);
  const offset = statement.lastIndexOf(name);

  assert.ok(start >= 0, statement);
  assert.ok(offset >= 0, name);

  const found = facts.filter(
    (fact) =>
      (fact.role === "ref" || fact.role === "call") &&
      fact.name === name &&
      fact.name_start === start + offset,
  );

  assert.equal(
    found.length,
    1,
    statement,
  );

  return found[0]!;
}

for (const extension of ["js", "ts"]) {
  it(`finds this and instance reads and calls in one function-origin query (${extension})`, () => {
    const code = `function work() {}
class A {
  run = work;
  inspect() {
    this.run;
    this.run();
  }
}
const obj = new A();
obj.run;
obj.run();
`;

    withGraph(
      extension,
      code,
      (file, facts, graph, root) => {
        const work = declaration(facts, "work");
        const field = declaration(facts, "run");

        for (const statement of [
          "this.run;",
          "this.run();",
          "obj.run;",
          "obj.run();",
        ]) {
          const site = siteAt(
            facts,
            code,
            statement,
          );

          assert.deepEqual(site.origin, { file, symbol: work.symbol });

          if (site.role === "call") {
            assert.deepEqual(site.binding, { file, symbol: field.symbol });
          }
        }

        const incoming = graphQuery(graph, {
          file,
          symbol: work.name,
          line: work.line,
        });

        assert.equal(incoming.error, undefined);

        assert.deepEqual(
          incoming.sites
            .filter((site) => site.name === "run")
            .sort((left, right) => (left.line ?? 0) - (right.line ?? 0))
            .map((site) => [site.role, site.line]),
          [
            ["ref", 5],
            ["call", 6],
            ["ref", 10],
            ["call", 11],
          ],
        );

        const db = openIndex(path.join(root, "index.sqlite"));

        try {
          writeRepo(
            db,
            "app",
            mapsOf(graph),
            { root, at: "this-property-reads" },
          );

          assert.deepEqual(readFactsMap(db, "app")[file]!.facts, facts);

          const stored = graphQuery(sqlIndex(db, root), {
            file,
            symbol: work.name,
            line: work.line,
          });

          assert.equal(stored.error, undefined);

          assert.deepEqual(
            stored.sites
              .filter((site) => site.name === "run")
              .sort((left, right) => (left.line ?? 0) - (right.line ?? 0))
              .map((site) => [site.role, site.line]),
            [
              ["ref", 5],
              ["call", 6],
              ["ref", 10],
              ["call", 11],
            ],
          );
        }

        finally {
          db.close();
        }
      },
    );
  });

  it(`follows saved property values in direct and nested this reads (${extension})`, () => {
    const code = `function work() {}
const service = { work };
class A {
  run = service.work;
  nested = { run: service.work };
  inspect() {
    this.run;
    this.nested.run;
    this.nested.run();
  }
}
const obj = new A();
obj.run;
obj.nested.run;
obj.nested.run();
`;

    withGraph(
      extension,
      code,
      (file, facts) => {
        const work = declaration(facts, "work");

        for (const statement of [
          "this.run;",
          "this.nested.run;",
          "this.nested.run();",
          "obj.run;",
          "obj.nested.run;",
          "obj.nested.run();",
        ]) {
          const site = siteAt(
            facts,
            code,
            statement,
          );

          assert.deepEqual(site.origin, { file, symbol: work.symbol });
        }
      },
    );
  });

  it(`keeps lexical, static and inherited this reads separate from dynamic this (${extension})`, () => {
    const code = `function work() {}
class Base {
  run = work;
  static run = work;
  inspect() {
    const arrow = () => this.run;
    function detached() { return this.run; }
    return arrow;
  }
  static inspect() { return this.run; }
}
class Child extends Base {
  inspectChild() { return this.run; }
}
const obj = new Child();
obj.run;
Base.run;
`;

    withGraph(
      extension,
      code,
      (file, facts) => {
        const work = declaration(facts, "work");

        for (const statement of [
          "const arrow = () => this.run;",
          "static inspect() { return this.run; }",
          "inspectChild() { return this.run; }",
          "obj.run;",
          "Base.run;",
        ]) {
          const site = siteAt(
            facts,
            code,
            statement,
          );

          assert.deepEqual(site.origin, { file, symbol: work.symbol });
        }

        const detached = siteAt(
          facts,
          code,
          "function detached() { return this.run; }",
        );

        assert.notEqual(detached.origin?.symbol, work.symbol);
      },
    );
  });

  it(`keeps overwritten fields as bindings instead of their initial function (${extension})`, () => {
    const code = `function work() {}
function replacement() {}
class A {
  run = work;
  replace() { this.run = replacement; }
  inspect() {
    this.run;
    this.run();
  }
}
const obj = new A();
obj.run;
obj.run();
`;

    withGraph(
      extension,
      code,
      (file, facts) => {
        const field = declaration(facts, "run");

        for (const statement of [
          "this.run = replacement;",
          "this.run;",
          "this.run();",
          "obj.run;",
          "obj.run();",
        ]) {
          const site = siteAt(
            facts,
            code,
            statement,
          );

          assert.deepEqual(site.origin, { file, symbol: field.symbol });

          if (site.role === "call") {
            assert.deepEqual(site.binding, { file, symbol: field.symbol });
          }
        }
      },
    );
  });
}
