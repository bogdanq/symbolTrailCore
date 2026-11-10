import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cyclesCard } from "../card.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import { file } from "../../facts-query/fixtures.ts";

describe("cycles", () => {
  it("edges listed as a.js → b.js", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          out: [{ to: "b.js", kind: "import", specifiers: ["x"] }],
        }),
        "b.js": file("b.js", {
          out: [{ to: "a.js", kind: "import", specifiers: ["y"] }],
        }),
      },
      { "a.js": { facts: [] }, "b.js": { facts: [] } },
      { root: "/proj" },
    );

    const text = cyclesCard(g, {});

    assert.ok(
      text.includes("a.js") && text.includes("b.js") && text.includes("→"),
      text,
    );
  });

  it("two edges from one file print that file once", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          out: [
            { to: "b.js", kind: "import", specifiers: ["x"], line: 1 },
            { to: "c.js", kind: "import", specifiers: ["y"], line: 2 },
          ],
        }),
        "b.js": file("b.js", {
          out: [{ to: "a.js", kind: "import", specifiers: ["z"], line: 1 }],
        }),
        "c.js": file("c.js", {
          out: [{ to: "a.js", kind: "import", specifiers: ["z"], line: 1 }],
        }),
      },
      { "a.js": { facts: [] }, "b.js": { facts: [] }, "c.js": { facts: [] } },
      { root: "/proj" },
    );

    const text = cyclesCard(g, {});
    assert.ok(text.includes("  a.js\n    1 → b.js\n    2 → c.js"), text);
    assert.ok(!text.includes("a.js:1"), text);
    assert.ok(!text.includes("a.js:2"), text);
    assert.ok(text.includes("b.js:1 → a.js"), text);
  });

  it("two edges into one snapshot print that repo once", () => {
    const meta = {
      root: "/proj",
      roots: [
        { name: "web", path: "/web" },
        { name: "ui", path: "/ui" },
      ],
    };

    const web = graphFromMaps(
      {
        "a.js": file("a.js", {
          out: [
            {
              to: "b.js",
              kind: "import",
              specifiers: ["x"],
              line: 1,
              repo: "ui",
            },
            {
              to: "c.js",
              kind: "import",
              specifiers: ["y"],
              line: 2,
              repo: "ui",
            },
          ],
        }),
      },
      { "a.js": { facts: [] } },
      meta,
      { repo: "web" },
    );

    const ui = graphFromMaps(
      {
        "b.js": file("b.js", {
          out: [
            {
              to: "a.js",
              kind: "import",
              specifiers: ["z"],
              line: 1,
              repo: "web",
            },
          ],
        }),
        "c.js": file("c.js", {
          out: [
            {
              to: "a.js",
              kind: "import",
              specifiers: ["z"],
              line: 1,
              repo: "web",
            },
          ],
        }),
      },
      { "b.js": { facts: [] }, "c.js": { facts: [] } },
      meta,
      { repo: "ui" },
    );

    const text = cyclesCard(indexFromMaps([web, ui], meta), {});

    assert.ok(
      text.includes("web\n  a.js\n    repo ui\n      1 → b.js\n      2 → c.js"),
      text,
    );

    assert.equal(
      text.split("repo ui").length,
      2,
      text,
    );
  });

  it("cross-repo cycle prints each snapshot once above its file", () => {
    const ui = graphFromMaps(
      {
        "b.js": file("b.js", {
          out: [
            {
              to: "a.js",
              kind: "import",
              specifiers: ["foo"],
              line: 1,
              repo: "web",
            },
          ],
          in: [
            {
              from: "a.js",
              kind: "import",
              specifiers: ["bar"],
              line: 1,
              repo: "web",
            },
          ],
        }),
      },
      { "b.js": { facts: [] } },
      { root: "/ui" },
      { repo: "ui" },
    );

    const web = graphFromMaps(
      {
        "a.js": file("a.js", {
          out: [
            {
              to: "b.js",
              kind: "import",
              specifiers: ["bar"],
              line: 1,
              repo: "ui",
            },
          ],
          in: [
            {
              from: "b.js",
              kind: "import",
              specifiers: ["foo"],
              line: 1,
              repo: "ui",
            },
          ],
        }),
      },
      { "a.js": { facts: [] } },
      { root: "/web" },
      { repo: "web" },
    );

    const text = cyclesCard(indexFromMaps([ui, web], { root: "/proj" }), {});
    assert.ok(text.includes("ui\n  b.js:1 → a.js repo web"), text);
    assert.ok(text.includes("web\n  a.js:1 → b.js repo ui"), text);
    assert.ok(!text.includes("repo ui →"), text);
    assert.ok(!text.includes("repo web →"), text);
  });

  it("scope repo lists snapshot cycle edges, skips the sink", () => {
    const meta = {
      root: "/proj",
      roots: [
        { name: "nodejs", path: "/nodejs" },
        {
          name: "cpa-front",
          path: "/cpa",
          out: [
            { to: "nodejs", kind: "import" as const, n: 1 },
            { to: "mobile", kind: "import" as const, n: 1 },
          ],
        },
        {
          name: "mobile",
          path: "/mobile",
          out: [
            { to: "nodejs", kind: "import" as const, n: 1 },
            { to: "cpa-front", kind: "import" as const, n: 1 },
          ],
        },
      ],
    };

    const text = cyclesCard(indexFromMaps([], meta), { scope: "repo" });
    assert.ok(text.includes("cycles repo 2"), text);
    assert.ok(text.includes("  cpa-front → mobile"), text);
    assert.ok(text.includes("  mobile → cpa-front"), text);
    assert.ok(!text.includes("nodejs"), text);
  });

  it("lists every cycle edge without a more line", () => {
    const n = 81;
    const fileMap: Record<string, ReturnType<typeof file>> = {};
    const factsMap: Record<string, { facts: [] }> = {};

    for (let i = 0; i < n; i++) {
      const id = `a${i}.js`;
      const to = `a${(i + 1) % n}.js`;

      fileMap[id] = file(id, {
        out: [{ to, kind: "import", specifiers: ["x"], line: 1 }],
      });

      factsMap[id] = { facts: [] };
    }

    const text = cyclesCard(
      graphFromMaps(
        fileMap,
        factsMap,
        { root: "/proj" },
      ),
      {},
    );

    assert.ok(text.includes("cycles 81"), text);
    assert.ok(text.includes("a0.js:1 → a1.js"), text);
    assert.ok(text.includes("a80.js:1 → a0.js"), text);
    assert.equal(text.includes("\nmore "), false);
    assert.equal(text.includes("next "), false);
  });
});
