/** File-map рёбра: side-effect, reexport, import type, import(). Не intra origin. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { buildFileGraph } from "../../src/code-index/file-graph";
import { buildRepoIndex } from "../../src/code-index/file-graph/repo";
import { createJavascriptPack } from "../../src/code-index/lang/index.ts";
import { importConsumers } from "../../src/mcp-graph/import-walk.ts";
import { withFixture, withRepoFixtures } from "../../src/test/pipeline.ts";

function fileMapOf(files: Record<string, string>) {
  return withFixture(
    files,
    (root) => buildFileGraph(root, createJavascriptPack(root)).fileMap,
  );
}

describe("file-map import edges", () => {
  it("finishes empty reexport diamonds and revisits incomplete exports from cycles", () => {
    const files: Record<string, string> = {
      "empty.js": "// no exports\n",
      "cycle-a.js": 'export * from "./cycle-b.js"; export const foo = 1;',
      "cycle-b.js": 'export * from "./cycle-a.js";',
    };

    for (let level = 0; level < 12; level++) {
      const target =
        level === 0 ? ["empty.js"] : [`a${level - 1}.js`, `b${level - 1}.js`];

      for (const prefix of ["a", "b"]) {
        files[`${prefix}${level}.js`] = target
          .map((file) => `export * from "./${file}";`)
          .join("\n");
      }
    }

    const fileMap = fileMapOf(files);

    assert.deepEqual(fileMap["a11.js"]!.exports, {});
    assert.deepEqual(fileMap["b11.js"]!.exports, {});

    assert.deepEqual(fileMap["cycle-a.js"]!.exports.foo, {
      file: "cycle-a.js",
      line: 1,
      offset: 43,
    });

    assert.deepEqual(fileMap["cycle-b.js"]!.exports.foo, {
      file: "cycle-a.js",
      line: 1,
      offset: 43,
    });

    assert.equal(fileMap["a11.js"]!.out.length, 2);
  });

  for (const extension of ["js", "ts"]) {
    it(`keeps snapshot order and package precedence for overlapping prefixes (${extension})`, () => {
      withRepoFixtures(
        {
          lib: {
            "package.json": JSON.stringify({
              name: "foo/sub",
              exports: { "./x": `./x.${extension}` },
            }),
            [`x.${extension}`]: "export const foo = 1;",
            [`sub/x.${extension}`]: "export const foo = 2;",
          },
          outer: {
            "package.json": JSON.stringify({
              name: "foo",
              exports: { "./sub/x": `./other.${extension}` },
            }),
            [`other.${extension}`]: "export const foo = 3;",
          },
          app: { [`a.${extension}`]: 'import { foo } from "foo/sub/x";' },
        },
        (directories) => {
          const library = { name: "foo", path: directories.lib! };
          const outer = { name: "outer", path: directories.outer! };
          const app = { name: "app", path: directories.app! };

          for (const [roots, repo, to] of [
            [[library, outer, app], "foo", `x.${extension}`],
            [[outer, library, app], "outer", `other.${extension}`],
          ] as const) {
            const index = buildRepoIndex([...roots], createJavascriptPack);

            const application = index.snapshots.find(
              (snapshot) => snapshot.name === "app",
            )!;

            assert.deepEqual(application.fileMap[`a.${extension}`]!.out, [
              { to, repo, kind: "import", specifiers: ["foo"], line: 1 },
            ]);
          }
        },
      );
    });

    it(`merges wide imports and mirrors high fan-in in insertion order (${extension})`, () => {
      const count = 128;
      const declarations: string[] = [];
      const imports: string[] = [`import "./leaf.${extension}";`];
      const files: Record<string, string> = {};

      for (let index = 0; index < count; index++) {
        declarations.push(`export const foo${index} = ${index};`);
        imports.push(`import { foo${index} } from "./leaf.${extension}";`);

        files[`consumer${index}.${extension}`] =
          `import { foo${index} } from "./leaf.${extension}";`;
      }

      files[`leaf.${extension}`] = declarations.join("\n");
      files[`a.${extension}`] = imports.join("\n");
      const fileMap = fileMapOf(files);

      const edge = fileMap[`a.${extension}`]!.out.find(
        (row) => !row.sideEffect,
      )!;

      assert.equal(fileMap[`a.${extension}`]!.out.length, 2);
      assert.equal(edge.line, 2);

      assert.deepEqual(
        edge.specifiers,
        Array.from({ length: count }, (_, index) => `foo${index}`),
      );

      assert.equal(fileMap[`leaf.${extension}`]!.in.length, count + 2);

      assert.deepEqual(
        fileMap[`leaf.${extension}`]!.in.find(
          (incoming) =>
            incoming.from === `a.${extension}` && !incoming.sideEffect,
        ),
        {
          from: `a.${extension}`,
          kind: "import",
          specifiers: edge.specifiers,
          line: 2,
          nameLine: Object.fromEntries(
            Array.from({ length: count - 1 }, (_, index) => [
              `foo${index + 1}`,
              index + 3,
            ]),
          ),
        },
      );
    });
  }

  for (const extension of ["js", "ts"]) {
    it(`keeps foreign barrel import and defining reexport separate (${extension})`, () => {
      withRepoFixtures(
        {
          lib: {
            [`index.${extension}`]: `export * from "./b.${extension}";`,
            [`b.${extension}`]: "export function foo() {}",
          },
          app: {
            [`a.${extension}`]: 'import { foo } from "lib";\nfoo();',
          },
        },
        (directories) => {
          const index = buildRepoIndex(
            [{ path: directories.lib! }, { path: directories.app! }],
            createJavascriptPack,
          );

          const library = index.snapshots.find(
            (snapshot) => snapshot.name === "lib",
          )!;

          const application = index.snapshots.find(
            (snapshot) => snapshot.name === "app",
          )!;

          assert.deepEqual(application.fileMap[`a.${extension}`]!.out, [
            {
              to: `index.${extension}`,
              kind: "import",
              specifiers: ["foo"],
              line: 1,
              repo: "lib",
            },
          ]);

          assert.deepEqual(library.fileMap[`index.${extension}`]!.out, [
            {
              to: `b.${extension}`,
              kind: "reexport",
              specifiers: ["*"],
              line: 1,
            },
          ]);
        },
      );
    });
  }

  it("resolves a file to its explicitly selected nested repository", () => {
    withFixture(
      {
        "a.ts": 'import { foo } from "@x/lib";\n',
        "lib/package.json": '{"name":"@x/lib","exports":"./index.ts"}',
        "lib/index.ts": "export function foo() {}\n",
      },
      (root) => {
        const index = buildRepoIndex(
          [
            { path: root, name: "app" },
            { path: path.join(root, "lib"), name: "lib" },
          ],
          createJavascriptPack,
        );

        const app = index.snapshots.find((snapshot) => snapshot.name === "app");

        assert.deepEqual(app?.fileMap["a.ts"]?.out, [
          {
            to: "index.ts",
            specifiers: ["foo"],
            kind: "import",
            line: 1,
            repo: "lib",
          },
        ]);
      },
    );
  });

  it("side-effect import ./leaf stays a file dependency without imported names", () => {
    const fileMap = fileMapOf({
      "leaf.js": "export function foo() {}\n",
      "app.js": 'import "./leaf"\n',
    });

    assert.deepEqual(fileMap["app.js"]?.out, [
      {
        to: "leaf.js",
        specifiers: ["*"],
        kind: "import",
        line: 1,
        sideEffect: true,
        importRange: { line: 1, column: 1, endLine: 1, endColumn: 16 },
      },
    ]);

    assert.deepEqual(fileMap["leaf.js"]?.in, [
      {
        from: "app.js",
        specifiers: ["*"],
        kind: "import",
        line: 1,
        sideEffect: true,
        importRange: { line: 1, column: 1, endLine: 1, endColumn: 16 },
      },
    ]);

    assert.deepEqual(importConsumers(fileMap, "leaf.js"), [
      { file: "app.js", specifiers: ["*"], line: 1, sideEffect: true },
    ]);

    assert.deepEqual(
      importConsumers(
        fileMap,
        "leaf.js",
        "foo",
      ),
      [],
    );
  });

  it("export { foo } from keeps reexport and defining export on leaf", () => {
    const fileMap = fileMapOf({
      "leaf.js": "export function foo() {}\n",
      "barrel.js": 'export { foo } from "./leaf"\n',
      "app.js": 'import { foo } from "./barrel"\nfoo()\n',
    });

    assert.deepEqual(fileMap["barrel.js"]?.out, [
      { to: "leaf.js", specifiers: ["foo"], kind: "reexport", line: 1 },
    ]);

    assert.deepEqual(fileMap["leaf.js"]?.in, [
      { from: "barrel.js", specifiers: ["foo"], kind: "reexport", line: 1 },
    ]);

    assert.deepEqual(fileMap["barrel.js"]?.exports.foo, {
      file: "leaf.js",
      line: 1,
      offset: 16,
    });

    assert.deepEqual(
      importConsumers(
        fileMap,
        "leaf.js",
        "foo",
      ),
      [{ file: "app.js", specifiers: ["foo"], line: 1 }],
    );
  });

  it("import type { Foo } is a file edge without needing an intra vertex", () => {
    const fileMap = fileMapOf({
      "leaf.ts": "export type Foo = number\n",
      "app.ts": 'import type { Foo } from "./leaf"\n',
    });

    assert.deepEqual(fileMap["app.ts"]?.out, [
      { to: "leaf.ts", specifiers: ["Foo"], kind: "import", line: 1 },
    ]);

    assert.deepEqual(fileMap["leaf.ts"]?.in, [
      { from: "app.ts", specifiers: ["Foo"], kind: "import", line: 1 },
    ]);

    assert.deepEqual(
      importConsumers(
        fileMap,
        "leaf.ts",
        "Foo",
      ),
      [{ file: "app.ts", specifiers: ["Foo"], line: 1 }],
    );
  });

  it("export type Foo and export interface Bar land in the file showcase", () => {
    const fileMap = fileMapOf({
      "leaf.ts":
        "export type Foo = number\nexport interface Bar { n: number }\n",
      "app.ts": 'import type { Foo, Bar } from "./leaf"\n',
    });

    assert.deepEqual(fileMap["leaf.ts"]?.exports.Foo, {
      file: "leaf.ts",
      line: 1,
      offset: 12,
    });

    assert.deepEqual(fileMap["leaf.ts"]?.exports.Bar, {
      file: "leaf.ts",
      line: 2,
      offset: 42,
    });
  });

  it("a.test.js → a.js import; tag test vs prod", () => {
    const fileMap = fileMapOf({
      "a.js": "export function foo() {}\n",
      "a.test.js": 'import { foo } from "./a.js"\nfoo()\n',
    });

    assert.equal(fileMap["a.js"]?.tag, undefined);
    assert.equal(fileMap["a.test.js"]?.tag, "test");

    assert.deepEqual(fileMap["a.test.js"]?.out, [
      { to: "a.js", specifiers: ["foo"], kind: "import", line: 1 },
    ]);

    assert.deepEqual(fileMap["a.js"]?.in, [
      { from: "a.test.js", specifiers: ["foo"], kind: "import", line: 1 },
    ]);
  });

  it("import() is a star file edge to the neighbor", () => {
    const fileMap = fileMapOf({
      "leaf.js": "export function foo() {}\n",
      "app.js": 'const m = await import("./leaf")\n',
    });

    assert.deepEqual(fileMap["app.js"]?.out, [
      { to: "leaf.js", specifiers: ["*"], kind: "import", line: 1 },
    ]);

    assert.deepEqual(fileMap["leaf.js"]?.in, [
      { from: "app.js", specifiers: ["*"], kind: "import", line: 1 },
    ]);

    assert.deepEqual(importConsumers(fileMap, "leaf.js"), [
      { file: "app.js", specifiers: ["foo"], line: 1 },
    ]);
  });

  it("multiline import keeps the statement line and a line per name", () => {
    const fileMap = fileMapOf({
      "leaf.js":
        "export function foo() {}\nexport function bar() {}\nexport function baz() {}\n",
      "app.js": 'import {\n  foo,\n  bar,\n  baz\n} from "./leaf"\n',
    });

    assert.deepEqual(fileMap["app.js"]?.out, [
      {
        to: "leaf.js",
        specifiers: ["foo", "bar", "baz"],
        kind: "import",
        line: 1,
        nameLine: { foo: 2, bar: 3, baz: 4 },
      },
    ]);

    assert.deepEqual(fileMap["leaf.js"]?.in, [
      {
        from: "app.js",
        specifiers: ["foo", "bar", "baz"],
        kind: "import",
        line: 1,
        nameLine: { foo: 2, bar: 3, baz: 4 },
      },
    ]);
  });

  it("import { foo as bar } records the line of foo, not the alias", () => {
    const fileMap = fileMapOf({
      "leaf.js": "export function foo() {}\n",
      "app.js": 'import {\n  foo as bar\n} from "./leaf"\n',
    });

    assert.deepEqual(fileMap["app.js"]?.out, [
      {
        to: "leaf.js",
        specifiers: ["foo"],
        kind: "import",
        line: 1,
        nameLine: { foo: 2 },
      },
    ]);
  });

  it("two imports of the same module keep statement and individual name lines", () => {
    const fileMap = fileMapOf({
      "leaf.js": "export function foo() {}\nexport function bar() {}\n",
      "app.js":
        '\nimport { foo } from "./leaf"\nimport { bar } from "./leaf"\n',
    });

    assert.deepEqual(fileMap["app.js"]?.out, [
      {
        to: "leaf.js",
        specifiers: ["foo", "bar"],
        kind: "import",
        line: 2,
        nameLine: { bar: 3 },
      },
    ]);

    assert.deepEqual(fileMap["leaf.js"]?.in, [
      {
        from: "app.js",
        specifiers: ["foo", "bar"],
        kind: "import",
        line: 2,
        nameLine: { bar: 3 },
      },
    ]);
  });

  it("export const { x } = obj lands x in file-map exports", () => {
    const fileMap = fileMapOf({
      "a.js": "export const { x } = obj\n",
    });

    assert.deepEqual(fileMap["a.js"]?.exports.x, {
      file: "a.js",
      line: 1,
      offset: 15,
    });

    assert.equal("obj" in (fileMap["a.js"]?.exports ?? {}), false);
  });

  it("b.ts in web imports foo from @x/ui → out.repo ui and L0 web→ui", () => {
    withRepoFixtures(
      {
        ui: {
          "package.json": '{"name":"@x/ui"}\n',
          "index.ts": "export function foo() {}\n",
        },
        web: {
          "b.ts": 'import { foo } from "@x/ui";\n',
        },
      },
      (dirs) => {
        const uiDir = dirs.ui;
        const webDir = dirs.web;

        if (!uiDir || !webDir) throw new Error("repo fixtures missing");

        const index = buildRepoIndex(
          [{ path: uiDir }, { path: webDir }],
          createJavascriptPack,
        );

        const ui = index.snapshots.find((s) => s.name === "ui");

        const web = index.snapshots.find((s) => s.name === "web");

        assert.equal(ui?.pkg, "@x/ui");

        assert.deepEqual(web?.fileMap["b.ts"]?.out, [
          {
            to: "index.ts",
            specifiers: ["foo"],
            kind: "import",
            line: 1,
            repo: "ui",
          },
        ]);

        assert.deepEqual(ui?.fileMap["index.ts"]?.in, [
          {
            from: "b.ts",
            specifiers: ["foo"],
            kind: "import",
            line: 1,
            repo: "web",
          },
        ]);

        const webRoot = index.meta.roots.find((r) => r.name === "web");

        assert.deepEqual(webRoot?.out, [{ to: "ui", kind: "import", n: 1 }]);
      },
    );
  });

  it('b.ts imports foo from @x/ui/button via exports["./button"]', () => {
    withRepoFixtures(
      {
        ui: {
          "package.json":
            '{"name":"@x/ui","exports":{"./button":"./src/button.ts"}}\n',
          "src/button.ts": "export function foo() {}\n",
        },
        web: {
          "b.ts": 'import { foo } from "@x/ui/button";\n',
        },
      },
      (dirs) => {
        const uiDir = dirs.ui;
        const webDir = dirs.web;

        if (!uiDir || !webDir) throw new Error("repo fixtures missing");

        const index = buildRepoIndex(
          [{ path: uiDir }, { path: webDir }],
          createJavascriptPack,
        );

        const ui = index.snapshots.find((s) => s.name === "ui");

        const web = index.snapshots.find((s) => s.name === "web");

        assert.deepEqual(web?.fileMap["b.ts"]?.out, [
          {
            to: "src/button.ts",
            specifiers: ["foo"],
            kind: "import",
            line: 1,
            repo: "ui",
          },
        ]);

        assert.deepEqual(ui?.fileMap["src/button.ts"]?.in, [
          {
            from: "b.ts",
            specifiers: ["foo"],
            kind: "import",
            line: 1,
            repo: "web",
          },
        ]);
      },
    );
  });

  it("index.tsx imports App from cpa/src/App by root name when pkg name differs", () => {
    withRepoFixtures(
      {
        cpa: {
          "package.json": '{"name":"pp"}\n',
          "src/App.tsx": "export function App() {}\n",
        },
        mobile: {
          "index.tsx": 'import { App } from "cpa/src/App"\n',
        },
      },
      (dirs) => {
        const cpaDir = dirs.cpa;
        const mobileDir = dirs.mobile;

        if (!cpaDir || !mobileDir) throw new Error("repo fixtures missing");

        const index = buildRepoIndex(
          [
            { path: cpaDir, name: "cpa" },
            { path: mobileDir, name: "mobile" },
          ],
          createJavascriptPack,
        );

        const cpa = index.snapshots.find((s) => s.name === "cpa");

        const mobile = index.snapshots.find((s) => s.name === "mobile");

        assert.equal(cpa?.pkg, "pp");

        assert.deepEqual(mobile?.fileMap["index.tsx"]?.out, [
          {
            to: "src/App.tsx",
            specifiers: ["App"],
            kind: "import",
            line: 1,
            repo: "cpa",
          },
        ]);

        assert.deepEqual(cpa?.fileMap["src/App.tsx"]?.in, [
          {
            from: "index.tsx",
            specifiers: ["App"],
            kind: "import",
            line: 1,
            repo: "mobile",
          },
        ]);
      },
    );
  });

  it("a.ts in nodejs imports foo from nodejs/src/b into the same snapshot", () => {
    withRepoFixtures(
      {
        nodejs: {
          "package.json": '{"name":"pp"}\n',
          "src/a.ts": 'import { foo } from "nodejs/src/b"\n',
          "src/b.ts": "export function foo() {}\n",
        },
      },
      (dirs) => {
        const root = dirs.nodejs;

        if (!root) throw new Error("repo fixtures missing");

        const index = buildRepoIndex(
          [{ path: root, name: "nodejs" }],
          createJavascriptPack,
        );

        const snap = index.snapshots.find((s) => s.name === "nodejs");

        assert.equal(snap?.pkg, "pp");

        assert.deepEqual(snap?.fileMap["src/a.ts"]?.out, [
          { to: "src/b.ts", specifiers: ["foo"], kind: "import", line: 1 },
        ]);

        assert.deepEqual(snap?.fileMap["src/b.ts"]?.in, [
          { from: "src/a.ts", specifiers: ["foo"], kind: "import", line: 1 },
        ]);
      },
    );
  });

  it("from react or a package not in roots is not an edge and never repo:null", () => {
    withRepoFixtures(
      {
        ui: {
          "package.json": '{"name":"@x/ui"}\n',
          "index.ts": "export function foo() {}\n",
        },
        web: {
          "b.ts":
            'import { foo } from "@x/ui";\nimport { x } from "react";\nimport { y } from "@x/other";\n',
        },
        other: {
          "package.json": '{"name":"@x/other"}\n',
          "index.ts": "export function y() {}\n",
        },
      },
      (dirs) => {
        const uiDir = dirs.ui;
        const webDir = dirs.web;

        if (!uiDir || !webDir) throw new Error("repo fixtures missing");

        const index = buildRepoIndex(
          [{ path: uiDir }, { path: webDir }],
          createJavascriptPack,
        );

        const web = index.snapshots.find((s) => s.name === "web");

        const out = web?.fileMap["b.ts"]?.out ?? [];

        assert.deepEqual(out, [
          {
            to: "index.ts",
            specifiers: ["foo"],
            kind: "import",
            line: 1,
            repo: "ui",
          },
        ]);

        const dump = JSON.stringify(out);
        assert.equal(dump.includes('"react"'), false);
        assert.equal(dump.includes("@x/other"), false);
        assert.equal(dump.includes('"repo":null'), false);

        for (const snap of index.snapshots) {
          for (const node of Object.values(snap.fileMap)) {
            for (const edge of [...node.out, ...node.in]) {
              assert.notEqual(edge.repo, null);
              assert.equal(JSON.stringify(edge).includes('"repo":null'), false);
            }
          }
        }
      },
    );
  });
});
