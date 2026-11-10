/** Пайплайн: file-map → facts → chunk-map. Git не обязателен. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import os from "os";
import path from "path";
import { buildFileGraph } from "../file-graph/build.ts";
import { buildFactsMap } from "../fact-graph/builder/build.ts";
import {
  buildChunkMap,
  chunkVectorText,
  classBodyWithoutMethods,
} from "./build-chunks.ts";
import { CHUNK_TEXT_LIMIT, EMBED_DIM, embed } from "./embed.ts";
import { createJavascriptPack } from "../lang/index.ts";
import type { ChunkMap } from "./chunk-types.ts";

async function withIndex(
  files: Record<string, string>,
  run: (ctx: {
    fileMap: ReturnType<typeof buildFileGraph>["fileMap"];
    factsMap: ReturnType<typeof buildFactsMap>;
    chunkMap: ChunkMap;
  }) => void | Promise<void>,
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "chunk-map-"));

  try {
    for (const [rel, body] of Object.entries(files)) {
      fs.writeFileSync(path.join(root, rel), body);
    }

    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);
    const chunkMap = await buildChunkMap({ fileMap, factsMap });
    await run({ fileMap, factsMap, chunkMap });
  }

  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function declOf(
  factsMap: ReturnType<typeof buildFactsMap>,
  file: string,
  name: string,
  declKind: string,
) {
  return factsMap[file]?.facts.find(
    (f) => f.role === "decl" && f.name === name && f.declKind === declKind,
  );
}

describe("buildChunkMap", () => {
  it("foo chunk text includes JSDoc when span starts at /**", async () => {
    const code = "/** docs */\nfunction foo() { return 1 }\n";

    await withIndex({ "a.js": code }, ({ factsMap, chunkMap }) => {
      const foo = declOf(
        factsMap,
        "a.js",
        "foo",
        "function",
      );

      assert.ok(foo);
      assert.equal(foo.span_start, code.indexOf("/**"));
      const slice = code.slice(foo.span_start, foo.span_end);
      assert.equal(slice.startsWith("/**"), true);
      assert.ok(slice.includes("function foo"));

      const fooChunk = chunkMap.chunks.find((c) => c.symbol === foo.symbol);

      assert.ok(fooChunk);
      assert.equal(fooChunk.span_start, foo.span_start);
      assert.equal(fooChunk.span_end, foo.span_end);
      assert.equal(fooChunk.text.startsWith("/**"), true);
      assert.ok(fooChunk.text.includes("docs"));
      assert.ok(fooChunk.text.includes("function foo"));
      assert.equal(fooChunk.text.includes("foo();"), false);
    });
  });

  it("foo decl chunk has symbol; export const x is chunk with symbol, not file chunk", async () => {
    await withIndex(
      {
        "a.js": "function foo() { return 1 }\n",
        "b.js": "export const x = 1;\n",
      },
      async ({ factsMap, chunkMap }) => {
        const foo = declOf(
          factsMap,
          "a.js",
          "foo",
          "function",
        );

        assert.ok(foo);

        const fooChunk = chunkMap.chunks.find((c) => c.file === "a.js");

        assert.ok(fooChunk);
        assert.equal(fooChunk.symbol, foo.symbol);
        assert.notEqual(fooChunk.symbol, "foo");
        assert.ok(fooChunk.text.includes("function foo"));
        assert.ok(fooChunk.text.includes("return 1"));
        assert.equal(fooChunk.span_start, foo.span_start);
        assert.equal(fooChunk.span_end, foo.span_end);
        assert.equal(fooChunk.line, foo.line);
        assert.equal(fooChunk.embedding?.length, EMBED_DIM);

        assert.deepEqual(
          fooChunk.embedding,
          await embed(
            chunkVectorText(
              "a.js",
              undefined,
              fooChunk.text,
            ),
          ),
        );

        assert.equal(
          chunkMap.chunks.some((c) => c.symbol === "__file_level__"),
          false,
        );

        const xDecl = declOf(
          factsMap,
          "b.js",
          "x",
          "variable",
        );

        assert.ok(xDecl);

        const ofB = chunkMap.chunks.filter((c) => c.file === "b.js");

        assert.equal(ofB.length, 1);
        const xChunk = ofB[0];
        assert.equal(xChunk.symbol, xDecl.symbol);
        assert.notEqual(xChunk.symbol, "x");
        assert.equal(xChunk.line, xDecl.line);
        assert.equal(xChunk.span_start, xDecl.span_start);
        assert.equal(xChunk.span_end, xDecl.span_end);
        assert.equal("symbol" in xChunk, true);
        assert.equal(xChunk.embedding?.length, EMBED_DIM);

        assert.deepEqual(
          xChunk.embedding,
          await embed(
            chunkVectorText(
              "b.js",
              undefined,
              xChunk.text,
            ),
          ),
        );
      },
    );
  });

  it("file without function class method or export const is file chunk line 1 without symbol", async () => {
    await withIndex({ "b.js": "console.log(1);\n" }, ({ chunkMap }) => {
      const bChunk = chunkMap.chunks.find((c) => c.file === "b.js");

      assert.ok(bChunk);
      assert.equal("symbol" in bChunk, false);
      assert.equal(bChunk.symbol, undefined);
      assert.equal(bChunk.line, 1);
      assert.ok(bChunk.text.includes("console.log(1)"));
      assert.equal(bChunk.embedding?.length, EMBED_DIM);

      assert.equal(
        chunkMap.chunks.some((c) => c.symbol === "__file_level__"),
        false,
      );
    });
  });

  it("local const and parameter inside foo are not L6 chunks", async () => {
    await withIndex(
      { "a.js": "function foo() { const y = 1; function bar(h) {} }\n" },
      ({ factsMap, chunkMap }) => {
        const foo = declOf(
          factsMap,
          "a.js",
          "foo",
          "function",
        );

        const bar = declOf(
          factsMap,
          "a.js",
          "bar",
          "function",
        );

        const y = declOf(
          factsMap,
          "a.js",
          "y",
          "variable",
        );

        const h = declOf(
          factsMap,
          "a.js",
          "h",
          "parameter",
        );

        assert.ok(foo && bar && y && h);

        const ofFile = chunkMap.chunks.filter((c) => c.file === "a.js");

        const fooChunk = ofFile.find((c) => c.symbol === foo.symbol);

        const barChunk = ofFile.find((c) => c.symbol === bar.symbol);

        assert.ok(fooChunk, "chunk for foo");
        assert.ok(barChunk, "nested function bar stays a function chunk");

        assert.equal(
          ofFile.some((c) => c.symbol === y.symbol),
          false,
          "local y is not an L6 chunk",
        );

        assert.equal(
          ofFile.some((c) => c.symbol === h.symbol),
          false,
          "parameter h is not an L6 chunk",
        );

        assert.equal(
          ofFile.some((c) => !("symbol" in c)),
          false,
          "not a file-level chunk",
        );
      },
    );
  });

  it("export const x and function foo in one file are two symbol chunks, not a file chunk", async () => {
    await withIndex(
      { "a.js": "export const x = 1;\nfunction foo() {}\n" },
      ({ factsMap, chunkMap }) => {
        const x = declOf(
          factsMap,
          "a.js",
          "x",
          "variable",
        );

        const foo = declOf(
          factsMap,
          "a.js",
          "foo",
          "function",
        );

        assert.ok(x && foo);

        const ofFile = chunkMap.chunks.filter((c) => c.file === "a.js");

        assert.equal(ofFile.length, 2);

        const xChunk = ofFile.find((c) => c.symbol === x.symbol);

        const fooChunk = ofFile.find((c) => c.symbol === foo.symbol);

        assert.ok(xChunk, "chunk for export const x");
        assert.ok(fooChunk, "chunk for foo");

        assert.equal(
          ofFile.some((c) => !("symbol" in c)),
          false,
          "not a file-level chunk",
        );
      },
    );
  });

  it("export type Foo is a symbol chunk; text includes the type body", async () => {
    const code = "export type Foo = { x: number }\n";

    await withIndex({ "a.ts": code }, ({ factsMap, chunkMap }) => {
      const foo = declOf(
        factsMap,
        "a.ts",
        "Foo",
        "type",
      );

      assert.ok(foo);

      const ofFile = chunkMap.chunks.filter((c) => c.file === "a.ts");

      assert.equal(ofFile.length, 1);
      const fooChunk = ofFile[0];
      assert.equal(fooChunk?.symbol, foo.symbol);
      assert.notEqual(fooChunk?.symbol, "Foo");
      assert.equal(fooChunk?.line, foo.line);
      assert.ok(fooChunk?.text.includes("{ x: number }"));
      assert.equal(fooChunk?.text.includes("function"), false);

      assert.equal(
        ofFile.some((c) => c.symbol == null),
        false,
        "not a file-level chunk",
      );

      const x = declOf(
        factsMap,
        "a.ts",
        "x",
        "variable",
      );

      assert.ok(x);

      assert.equal(
        ofFile.some((c) => c.symbol === x.symbol),
        false,
      );
    });
  });

  it("export const { x } = obj is a chunk with symbol x", async () => {
    await withIndex(
      { "a.js": "export const { x } = obj;\n" },
      ({ factsMap, chunkMap }) => {
        const x = declOf(
          factsMap,
          "a.js",
          "x",
          "variable",
        );

        assert.ok(x);

        const ofFile = chunkMap.chunks.filter((c) => c.file === "a.js");

        assert.equal(ofFile.length, 1);
        const xChunk = ofFile[0];
        assert.equal(xChunk.symbol, x.symbol);
        assert.notEqual(xChunk.symbol, "x");
        assert.equal("symbol" in xChunk, true);

        assert.equal(
          ofFile.some((c) => !("symbol" in c)),
          false,
          "not a file-level chunk",
        );
      },
    );
  });

  it("class C { meth() {} } is two chunks (class + method), not one file chunk", async () => {
    const code = "class C { meth() {} }\n";

    await withIndex({ "a.js": code }, async ({ factsMap, chunkMap }) => {
      const cls = declOf(
        factsMap,
        "a.js",
        "C",
        "class",
      );

      const meth = declOf(
        factsMap,
        "a.js",
        "meth",
        "method",
      );

      assert.ok(cls && meth);
      assert.ok(cls.span_start != null && cls.span_end != null);
      assert.ok(meth.span_start != null && meth.span_end != null);

      const ofFile = chunkMap.chunks.filter((c) => c.file === "a.js");

      assert.equal(ofFile.length, 2);

      const classChunk = ofFile.find((c) => c.symbol === cls.symbol);

      const methChunk = ofFile.find((c) => c.symbol === meth.symbol);

      assert.ok(classChunk, "chunk for class C");
      assert.ok(methChunk, "chunk for meth");
      assert.equal(classChunk.symbol, cls.symbol);
      assert.equal(methChunk.symbol, meth.symbol);
      assert.notEqual(classChunk.symbol, methChunk.symbol);

      assert.equal(
        ofFile.some((c) => !("symbol" in c)),
        false,
        "not a file-level chunk",
      );

      assert.ok(classChunk.text.includes("meth"));
      assert.ok(methChunk.text.includes("meth"));

      const classBody = classBodyWithoutMethods(
        code,
        cls.span_start,
        cls.span_end,
        [{ span_start: meth.span_start, span_end: meth.span_end }],
      ).slice(0, CHUNK_TEXT_LIMIT);

      const classVector = chunkVectorText(
        "a.js",
        undefined,
        classBody,
      );

      assert.equal(classVector.includes("meth"), false);
      assert.deepEqual(classChunk.embedding, await embed(classVector));
    });
  });

  it("pure reexport barrel b.js has no chunk; a.js with export function foo has chunk", async () => {
    await withIndex(
      {
        "a.js": "export function foo() {}\n",
        "b.js": 'export { foo } from "./a.js";\n',
      },
      ({ factsMap, chunkMap }) => {
        const foo = declOf(
          factsMap,
          "a.js",
          "foo",
          "function",
        );

        assert.ok(foo);

        const ofA = chunkMap.chunks.filter((c) => c.file === "a.js");

        assert.equal(ofA.length, 1);
        assert.equal(ofA[0]?.symbol, foo.symbol);

        assert.equal(
          chunkMap.chunks.some((c) => c.file === "b.js"),
          false,
        );
      },
    );
  });

  it("chunk.symbol equals fact.symbol of that decl", async () => {
    await withIndex(
      { "a.js": "function foo() { return 1 }\n" },
      ({ factsMap, chunkMap }) => {
        const foo = declOf(
          factsMap,
          "a.js",
          "foo",
          "function",
        );

        assert.ok(foo);
        assert.equal(chunkMap.chunks[0]?.symbol, foo.symbol);
      },
    );
  });

  it("file-map a.js → b.js import foo is unchanged", async () => {
    await withIndex(
      {
        "a.js": 'import { foo } from "./b.js";\nfoo();\n',
        "b.js": "export function foo() {}\n",
      },
      ({ fileMap, factsMap, chunkMap }) => {
        assert.deepEqual(fileMap["a.js"]?.out, [
          { to: "b.js", specifiers: ["foo"], kind: "import", line: 1 },
        ]);

        assert.deepEqual(fileMap["b.js"]?.in, [
          { from: "a.js", specifiers: ["foo"], kind: "import", line: 1 },
        ]);

        const node = fileMap["a.js"];
        assert.ok(node);

        assert.deepEqual(Object.keys(node).sort(), [
          "absPath",
          "exports",
          "id",
          "in",
          "out",
        ]);

        assert.equal("authors" in node, false);

        const foo = declOf(
          factsMap,
          "b.js",
          "foo",
          "function",
        );

        assert.ok(foo);
        assert.equal("embedding" in foo, false);

        const fooChunk = chunkMap.chunks.find((c) => c.symbol === foo.symbol);

        assert.ok(fooChunk);
        assert.equal(fooChunk.file, "b.js");
        assert.equal(fooChunk.text.includes("import { foo }"), false);
        assert.equal(fooChunk.text.includes("foo();"), false);
      },
    );
  });

  it("giant function foo is one chunk; text truncated to 4096; embed dim 768", async () => {
    const body = `function foo() {\n${"  const a = 1;\n".repeat(400)}\n}\n`;

    await withIndex({ "a.js": body }, async ({ factsMap, chunkMap }) => {
      const foo = declOf(
        factsMap,
        "a.js",
        "foo",
        "function",
      );

      assert.ok(foo);

      const ofFile = chunkMap.chunks.filter((c) => c.file === "a.js");

      assert.equal(
        ofFile.length,
        1,
        "one Point, not 300-500 windows",
      );

      const chunk = ofFile[0];
      assert.equal(chunk.symbol, foo.symbol);
      assert.ok(body.length > CHUNK_TEXT_LIMIT);
      assert.equal(chunk.text.length, CHUNK_TEXT_LIMIT);
      assert.equal(chunk.embedding?.length, EMBED_DIM);

      assert.deepEqual(
        chunk.embedding,
        await embed(
          chunkVectorText(
            "a.js",
            undefined,
            chunk.text,
          ),
        ),
      );
    });
  });

  it("same text twice through embed yields the same vector of length 768", async () => {
    const text = "a.js\nfunction foo() { return 1 }\n";
    const a = await embed(text);
    const b = await embed(text);
    assert.equal(a.length, EMBED_DIM);
    assert.equal(b.length, EMBED_DIM);
    assert.deepEqual(a, b);
  });

  it("two foo decls with one symbol are one chunk, the later span", async () => {
    await withIndex(
      {
        "a.ts":
          "export function foo(a: string): string;\nexport function foo(a: string) { return a; }\n",
      },
      ({ chunkMap }) => {
        const foos = chunkMap.chunks.filter(
          (c) => c.file === "a.ts" && c.symbol?.endsWith("/foo/function"),
        );

        assert.equal(foos.length, 1);
        assert.match(foos[0]?.text ?? "", /return a/);
      },
    );
  });

  it("embed false keeps text and does not set embedding", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "chunk-map-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        "function foo() { return 1 }\n",
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const chunkMap = await buildChunkMap({ fileMap, factsMap, embed: false });

      const foo = chunkMap.chunks.find((c) => c.file === "a.js");

      assert.ok(foo);
      assert.match(foo.text, /function foo/);
      assert.equal("embedding" in foo, false);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("empty root is chunks []", async () => {
    await withIndex({}, ({ chunkMap }) => {
      assert.deepEqual(chunkMap.chunks, []);
    });
  });
});
