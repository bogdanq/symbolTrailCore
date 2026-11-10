import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Fact } from "../../../code-index/fact-graph/index";
import { graphFromMaps } from "../../load";
import { graphQuery } from "../index.ts";
import { file } from "../fixtures.ts";

const origin = { file: "a.js", symbol: "a.js///foo/function" };

function shapedGraph(facts: Fact[]) {
  return graphFromMaps(
    {
      "a.js": file("a.js", {
        exports: { foo: { file: "a.js", line: 1 } },
        in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 1 }],
      }),
      "b.js": file("b.js", {
        out: [{ to: "a.js", kind: "import", specifiers: ["foo"], line: 1 }],
      }),
    },
    {
      "a.js": {
        facts: [
          {
            role: "decl",
            name: "foo",
            symbol: "a.js///foo/function",
            line: 1,
            declKind: "function",
          },
        ],
      },
      "b.js": { facts },
    },
    { root: "/proj" },
  );
}

function manyCalls(n: number): Fact[] {
  const facts: Fact[] = [];

  for (let i = 0; i < n; i++) {
    facts.push({
      role: "call",
      name: "foo",
      symbol: `b.js///foo/call/${i}`,
      line: i + 1,
      origin,
    });
  }

  return facts;
}

describe("page limit / exclude / compact", () => {
  it("summary keeps every site when limit and exclude are set", () => {
    const g = shapedGraph([
      ...manyCalls(11),
      {
        role: "ref",
        name: "fx",
        symbol: "b.js///fx/ref",
        line: 20,
        access: "read",
        origin,
      },
    ]);

    const summary = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      format: "summary",
      limit: 10,
      exclude: ["binding"],
    });

    assert.equal(summary.total, 13);
    assert.equal(summary.count, 13);
    assert.equal(summary.sites.length, 0);
    assert.equal(summary.truncated, undefined);
    assert.equal(summary.cursor, undefined);
  });

  it("page limit 10 sets truncated and cursor; the next cursor continues", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
        "b.js": { facts: manyCalls(12) },
      },
      { root: "/proj" },
    );

    const page = graphQuery(g, { file: "a.js", symbol: "foo", limit: 10 });
    assert.equal(page.sites.length, 10);
    assert.equal(page.truncated, true);
    assert.equal(page.cursor, 10);

    const rest = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      limit: 10,
      cursor: page.cursor,
    });

    assert.equal(rest.sites.length, 2);
    assert.equal(rest.truncated, undefined);
    assert.equal(rest.cursor, undefined);
  });

  it("exclude binding drops ref with access read and keeps write, type, and import", () => {
    const g = shapedGraph([
      {
        role: "call",
        name: "foo",
        symbol: "b.js///foo/call",
        line: 2,
        origin,
      },
      {
        role: "ref",
        name: "fx",
        symbol: "b.js///fx/ref",
        line: 3,
        access: "read",
        origin,
      },
      {
        role: "ref",
        name: "fy",
        symbol: "b.js///fy/ref",
        line: 4,
        access: "write",
        origin,
      },
      {
        role: "type",
        name: "Foo",
        symbol: "b.js///Foo/type",
        line: 5,
        origin,
      },
    ]);

    const kept = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      exclude: ["binding"],
    });

    assert.equal(
      kept.sites.some((s) => s.role === "ref" && s.access === "read"),
      false,
    );

    assert.ok(kept.sites.some((s) => s.role === "ref" && s.access === "write"));
    assert.ok(kept.sites.some((s) => s.role === "type"));
    assert.ok(kept.sites.some((s) => s.role === "import"));

    const stripped = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      exclude: ["binding", "type", "import"],
    });

    assert.equal(
      stripped.sites.some(
        (s) => s.role === "type" || s.role === "import" || s.access === "read",
      ),
      false,
    );

    assert.ok(stripped.sites.some((s) => s.role === "call"));
  });

  it("compact sites are only f l r s", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-compact-"));

    try {
      const bPath = path.join(root, "b.js");
      fs.writeFileSync(bPath, "const fx = foo();\n");

      const g = graphFromMaps(
        {
          "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
          "b.js": file("b.js", { absPath: bPath }),
        },
        {
          "a.js": {
            facts: [
              {
                role: "decl",
                name: "foo",
                symbol: "a.js///foo/function",
                line: 1,
                declKind: "function",
              },
            ],
          },
          "b.js": {
            facts: [
              {
                role: "call",
                name: "foo",
                symbol: "b.js///foo/call",
                line: 1,
                parent: "b.js///main/function",
                origin,
              },
            ],
          },
        },
        { root: "/proj" },
      );

      const bare = graphQuery(g, {
        file: "a.js",
        symbol: "foo",
        format: "compact",
      });

      const bareRow = bare.sites[0] as unknown as Record<string, unknown>;
      assert.deepEqual(Object.keys(bareRow).sort(), ["f", "l", "r"]);
      assert.equal(bareRow.f, "b.js");
      assert.equal(bareRow.l, 1);
      assert.equal(bareRow.r, "call");

      const withSnippet = graphQuery(g, {
        file: "a.js",
        symbol: "foo",
        format: "compact",
        include: ["snippet"],
      });

      const row = withSnippet.sites[0] as unknown as Record<string, unknown>;
      assert.deepEqual(Object.keys(row).sort(), ["f", "l", "r", "s"]);
      assert.equal(row.s, "const fx = foo();");
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
