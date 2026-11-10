import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { file } from "../../facts-query/fixtures.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import { importCyclesQuery } from "../query.ts";

describe("import_cycles", () => {
  it("import_cycles: a.js ↔ b.js import cycle → edges + why", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          out: [{ to: "b.js", kind: "import", specifiers: ["bar"] }],
          in: [{ from: "b.js", kind: "import", specifiers: ["foo"] }],
        }),
        "b.js": file("b.js", {
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
          in: [{ from: "a.js", kind: "import", specifiers: ["bar"] }],
        }),
      },
      { "a.js": { facts: [] }, "b.js": { facts: [] } },
      { root: "/proj" },
    );

    const env = importCyclesQuery(g, {});

    assert.ok(
      env.sites.some(
        (s) => s.file === "a.js" && s.name === "b.js" && s.role === "import",
      ),
    );

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.name === "a.js" && s.role === "import",
      ),
    );

    assert.ok(env.why);
    assert.equal(env.why?.reason, "cycle");
  });

  it("import_cycles: a.js (web) ↔ b.js (ui) cross-repo cycle; repo narrows to one snapshot", () => {
    const ui = graphFromMaps(
      {
        "b.js": file("b.js", {
          out: [
            { to: "a.js", kind: "import", specifiers: ["foo"], repo: "web" },
          ],
          in: [
            { from: "a.js", kind: "import", specifiers: ["bar"], repo: "web" },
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
            { to: "b.js", kind: "import", specifiers: ["bar"], repo: "ui" },
          ],
          in: [
            { from: "b.js", kind: "import", specifiers: ["foo"], repo: "ui" },
          ],
        }),
      },
      { "a.js": { facts: [] } },
      { root: "/web" },
      { repo: "web" },
    );

    const index = indexFromMaps([ui, web], { root: "/proj" });
    const env = importCyclesQuery(index, {});
    assert.equal(env.sites.length, 2);

    assert.ok(
      env.sites.some(
        (s) =>
          s.file === "a.js" &&
          s.name === "b.js" &&
          s.repo === "web" &&
          s.origin?.file === "b.js" &&
          s.origin?.repo === "ui",
      ),
    );

    assert.ok(
      env.sites.some(
        (s) =>
          s.file === "b.js" &&
          s.name === "a.js" &&
          s.repo === "ui" &&
          s.origin?.file === "a.js" &&
          s.origin?.repo === "web",
      ),
    );

    assert.equal(env.why?.reason, "cycle");
    const narrow = importCyclesQuery(index, { repo: "web" });
    assert.deepEqual(narrow.sites, []);
    assert.equal(narrow.why, undefined);
  });
});

describe("import_cycles total", () => {
  it("total is the edge count before the cap", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          out: [{ to: "b.js", kind: "import", specifiers: ["bar"] }],
          in: [{ from: "b.js", kind: "import", specifiers: ["foo"] }],
        }),
        "b.js": file("b.js", {
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
          in: [{ from: "a.js", kind: "import", specifiers: ["bar"] }],
        }),
      },
      { "a.js": { facts: [] }, "b.js": { facts: [] } },
      { root: "/proj" },
    );

    const full = importCyclesQuery(g, {});
    assert.equal(full.total, 2);
    assert.equal(full.count, 2);
    assert.equal(full.truncated, undefined);
    const page = importCyclesQuery(g, { limit: 1 });
    assert.equal(page.total, 2);
    assert.equal(page.count, 1);
    assert.equal(page.sites.length, 1);
    assert.equal(page.truncated, true);
  });
});
