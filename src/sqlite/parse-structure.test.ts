/** Корректная упаковка и хеш не заменяют проверку вложенного синтаксиса. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { deflateRawSync } from "node:zlib";
import { buildFileGraph } from "../code-index/file-graph";
import { createJavascriptPack } from "../code-index/lang";
import type { ParsedFile } from "../code-index/run/parse/parse-pool.ts";
import { encodeParsedFile } from "./parse-codec.ts";
import { encodePayload } from "./parse-codec/payload.ts";
import { ParseCacheError } from "./parse-codec/error.ts";
import { fixture, saveFixture } from "./parse-cache-tests/fixture.ts";
import { openIndex, readParsedFiles } from "./store.ts";

const BINDING = { local: "target", source: "./target", importedName: "target" };
const SITE = { file: "entry.ts", line: 1, offset: 0 };
const FACT = { role: "call", name: "target", symbol: "target/call", line: 1 };
const IMPORT = { source: "./target", kind: "import", specifiers: ["target"] };
const SCOPE = { name: "target", start: 0, end: 10, space: "value" };

const DRAFT = {
  local: {},
  bindings: [BINDING],
  named: [],
  from: [],
};

const METADATA_CASES: Record<string, object> = {
  "bindings: [null]": { draft: { ...DRAFT, bindings: [null] } },
  "binding.local": {
    draft: { ...DRAFT, bindings: [{ ...BINDING, local: 1 }] },
  },
  "binding.source": {
    draft: { ...DRAFT, bindings: [{ ...BINDING, source: null }] },
  },
  "binding.importedName": {
    draft: { ...DRAFT, bindings: [{ local: "a", source: "b" }] },
  },
  "local: null": { draft: { ...DRAFT, local: { target: null } } },
  "local.file": {
    draft: { ...DRAFT, local: { target: { ...SITE, file: 1 } } },
  },
  "local.line": {
    draft: { ...DRAFT, local: { target: { ...SITE, line: 0 } } },
  },
  "local.offset": {
    draft: { ...DRAFT, local: { target: { ...SITE, offset: -1 } } },
  },
  "named: [null]": { draft: { ...DRAFT, named: [null] } },
  "named.exported": { draft: { ...DRAFT, named: [{ local: "a", line: 1 }] } },
  "named.line": {
    draft: { ...DRAFT, named: [{ local: "a", exported: "b", line: 1.5 }] },
  },
  "from: [null]": { draft: { ...DRAFT, from: [null] } },
  "from.source": {
    draft: { ...DRAFT, from: [{ source: 1, star: true, specs: [] }] },
  },
  "from.star": { draft: { ...DRAFT, from: [{ source: "a", specs: [] }] } },
  "from.specs": {
    draft: { ...DRAFT, from: [{ source: "a", star: false, specs: [null] }] },
  },
  "from.namespace": {
    draft: {
      ...DRAFT,
      from: [{ source: "a", star: false, specs: [], namespace: null }],
    },
  },
  "imports: [null]": { imports: [null] },
  "import.source": { imports: [{ ...IMPORT, source: [] }] },
  "import.kind": { imports: [{ ...IMPORT, kind: "unknown" }] },
  "import.specifiers": { imports: [{ ...IMPORT, specifiers: [null] }] },
  "import.sideEffect": { imports: [{ ...IMPORT, sideEffect: false }] },
  "import.line": { imports: [{ ...IMPORT, line: -1 }] },
  "import.nameLine": { imports: [{ ...IMPORT, nameLine: { target: "1" } }] },
  "import.importRange": { imports: [{ ...IMPORT, importRange: { line: 1 } }] },
  "import.loaderResult": {
    imports: [
      {
        ...IMPORT,
        loaderResult: { start: 0, end: 1, name: "a", factory: null },
      },
    ],
  },
  "references.paths": {
    references: { paths: [null], types: [], imports: [], relativeImports: [] },
  },
};

const BODY_CASES: Record<string, object> = {
  "facts: [null]": { facts: [null] },
  "fact.role": { facts: [{ ...FACT, role: "unknown" }] },
  "fact.name": { facts: [{ ...FACT, name: null }] },
  "fact.symbol": { facts: [{ ...FACT, symbol: 1 }] },
  "fact.line": { facts: [{ ...FACT, line: 0 }] },
  "fact.declKind": { facts: [{ ...FACT, declKind: "unknown" }] },
  "fact.args": { facts: [{ ...FACT, args: [null] }] },
  "fact.name_start": { facts: [{ ...FACT, name_start: -1 }] },
  "fact.referenceKind": { facts: [{ ...FACT, referenceKind: "unknown" }] },
  "fact.isNew": { facts: [{ ...FACT, isNew: "true" }] },
  "fact.parent": { facts: [{ ...FACT, parent: {} }] },
  "fact.initializedBy": { facts: [{ ...FACT, initializedBy: 1 }] },
  "fact.initializedByRepo": { facts: [{ ...FACT, initializedByRepo: 1 }] },
  "fact.importBinding": {
    facts: [{ ...FACT, importBinding: { source: "a" } }],
  },
  "fact.origin": { facts: [{ ...FACT, origin: null }] },
  "fact.binding": { facts: [{ ...FACT, binding: { file: "a" } }] },
  "fact.originResolution": {
    facts: [
      { ...FACT, originResolution: { source: "local", target: "unknown" } },
    ],
  },
  "fact.lib": { facts: [{ ...FACT, lib: { pkg: "a", name: "b", i: -1 } }] },
  "fact.targetCandidates": {
    facts: [
      {
        ...FACT,
        targetCandidates: { reason: "union", complete: true, targets: [null] },
      },
    ],
  },
  "fact.likely": { facts: [{ ...FACT, likely: "unknown" }] },
  "fact.access": { facts: [{ ...FACT, access: "unknown" }] },
  "scopes: null": { scopes: null },
  "scopes.bindings": { scopes: { bindings: [null], valueTypes: [] } },
  "scope.name": {
    scopes: { bindings: [{ ...SCOPE, name: 1 }], valueTypes: [] },
  },
  "scope.space": {
    scopes: { bindings: [{ ...SCOPE, space: "unknown" }], valueTypes: [] },
  },
  "scope.range": {
    scopes: { bindings: [{ ...SCOPE, start: 11 }], valueTypes: [] },
  },
  "scope.symbol": {
    scopes: { bindings: [{ ...SCOPE, symbol: 1 }], valueTypes: [] },
  },
  "scope.initializerCall": {
    scopes: { bindings: [{ ...SCOPE, initializerCall: -1 }], valueTypes: [] },
  },
  "scopes.valueTypes": { scopes: { bindings: [], valueTypes: [null] } },
};

it("сохраняет поддержанные необязательные поля и минимальный ParsedFile в обоих форматах", () => {
  fixture((root, database) => {
    const db = openIndex(database);

    try {
      const parsed = saveFixture(db, root).get("entry.ts")!;

      const fact: ParsedFile["facts"][number] = {
        role: "ref",
        name: "target",
        symbol: "target/ref",
        line: 1,
        declKind: "type-parameter",
        name_start: 0,
        name_end: 6,
        call_start: 0,
        call_end: 8,
        referenceKind: "property-key",
        inFunction: "run",
        inClass: "Container",
        parent: "Container/run",
        args: ["argument"],
        object: "this",
        isNew: false,
        guard: "condition",
        origin: { file: "target.js", symbol: "target", repo: "app" },
        binding: { file: "entry.ts", symbol: "target" },
        importBinding: {
          source: "./target",
          importedName: "target",
          typeOnly: true,
        },
        originResolution: { source: "typescript", target: "contract" },
        lib: { pkg: "lib", name: "target", i: 0 },
        targetCandidates: {
          reason: "union",
          complete: false,
          targets: [
            {
              kind: "indexed",
              file: "target.js",
              symbol: "target",
              target: "declaration",
            },
            { kind: "library", lib: { pkg: "lib", name: "target" } },
          ],
        },
        likely: "any",
        signature: "target()",
        span_start: 0,
        span_end: 8,
        access: "write",
        jsxAttr: "handler",
        overrides: "base/target",
      };

      const supported: ParsedFile = {
        ...parsed,
        facts: [fact],
        imports: [
          {
            source: "./target",
            kind: "reexport",
            specifiers: ["target"],
            sideEffect: true,
            line: 1,
            nameLine: { target: 1 },
            importRange: { line: 1, column: 1, endLine: 1, endColumn: 10 },
            loaderResult: {
              start: 0,
              end: 10,
              name: "target",
              bindingEnd: 10,
              factory: { name: "load", start: 0, member: "then" },
            },
          },
        ],
        draft: {
          local: { target: SITE },
          bindings: [BINDING],
          named: [{ local: "target", exported: "alias", line: 1 }],
          from: [
            { source: "./target", star: true, specs: [] },
            {
              source: "./target",
              star: false,
              specs: [{ imported: "target", exported: "alias", line: 1 }],
            },
            {
              source: "./target",
              star: false,
              specs: [],
              namespace: { name: "targets", line: 1 },
            },
          ],
        },
        scopes: {
          bindings: [
            {
              name: "value",
              start: 0,
              end: 10,
              space: "value",
              symbol: "value",
              initializerCall: 0,
            },
            { name: "type", start: 0, end: 10, space: "type" },
            { name: "both", start: 0, end: 10, space: "both" },
          ],
          valueTypes: [0, 5],
        },
      };

      const minimal: ParsedFile = {
        id: parsed.id,
        imports: [],
        facts: [],
        draft: { local: {}, bindings: [], named: [], from: [] },
      };

      for (const expected of [supported, minimal]) {
        const payloads = [
          Buffer.concat([
            Buffer.from("STPC\x01"),
            deflateRawSync(JSON.stringify(expected)),
          ]),
          encodeParsedFile(expected),
        ];

        for (const payload of payloads) {
          db.prepare(
            "UPDATE file_parse SET payload = ? WHERE repo = ? AND file = ?",
          ).run(
            payload,
            "app",
            "entry.ts",
          );

          for (const metadataOnly of [false, true]) {
            const restored = readParsedFiles(
              db,
              "app",
              { metadataOnly },
            ).get("entry.ts")!;

            assert.deepEqual(
              { ...restored, scopes: restored.scopes },
              { ...expected, scopes: expected.scopes },
            );
          }
        }
      }
    }

    finally {
      db.close();
    }
  });
});

it("отклоняет повреждённые элементы до восстановления синтаксиса, сохраняя ленивое чтение тела", () => {
  fixture((root, database) => {
    const db = openIndex(database);

    try {
      const parsed = saveFixture(db, root).get("entry.ts")!;
      const { facts, scopes, ...metadata } = parsed;
      const body = { facts, scopes };

      const replace = db.prepare(
        "UPDATE file_parse SET payload = ? WHERE repo = ? AND file = ?",
      );

      for (const [section, cases] of Object.entries({
        metadata: METADATA_CASES,
        body: BODY_CASES,
      })) {
        for (const [name, patch] of Object.entries(cases)) {
          const damagedMetadata = {
            ...metadata,
            ...(section === "metadata" ? patch : {}),
          };

          const damagedBody = { ...body, ...(section === "body" ? patch : {}) };

          const payloads = [
            Buffer.concat([
              Buffer.from("STPC\x01"),
              deflateRawSync(
                JSON.stringify({ ...damagedMetadata, ...damagedBody }),
              ),
            ]),
            encodePayload(damagedMetadata, damagedBody),
          ];

          for (const [version, payload] of payloads.entries()) {
            replace.run(
              payload,
              "app",
              "entry.ts",
            );

            const label = `${name}, payload v${version + 1}`;

            assert.throws(
              () => readParsedFiles(db, "app"),
              ParseCacheError,
              label,
            );

            const readMetadata = () =>
              readParsedFiles(
                db,
                "app",
                { metadataOnly: true },
              );

            if (section === "metadata" || version === 0) {
              assert.throws(
                readMetadata,
                ParseCacheError,
                label,
              );
            }

            else {
              const lazy = readMetadata().get("entry.ts")!;
              assert.deepEqual(lazy.draft, parsed.draft);

              assert.throws(
                () => lazy.facts,
                ParseCacheError,
                label,
              );

              assert.throws(
                () => lazy.scopes,
                ParseCacheError,
                label,
              );
            }
          }
        }
      }
    }

    finally {
      db.close();
    }
  });
});

it("восстанавливает граф из штатного и отсутствующего кэша, а bindings: [null] останавливает в codec", () => {
  fixture((root, database) => {
    const db = openIndex(database);

    try {
      const expected = saveFixture(db, root);

      const rebuild = () =>
        buildFileGraph(
          root,
          createJavascriptPack(root),
          {
            parsed: readParsedFiles(
              db,
              "app",
              { metadataOnly: true },
            ),
          },
        );

      const initial = rebuild();
      assert.deepEqual(initial.parsed, expected);

      assert.ok(
        initial.fileMap["entry.ts"]!.out.some(
          (edge) => edge.to === "target.js",
        ),
      );

      const { facts, scopes, ...metadata } = expected.get("entry.ts")!;

      db.prepare(
        "UPDATE file_parse SET payload = ? WHERE repo = ? AND file = ?",
      ).run(
        encodePayload(
          { ...metadata, ...METADATA_CASES["bindings: [null]"] },
          { facts, scopes },
        ),
        "app",
        "entry.ts",
      );

      assert.throws(rebuild, ParseCacheError);
      db.prepare("DELETE FROM file_parse WHERE repo = ?").run("app");
      assert.equal(readParsedFiles(db, "app").size, 0);
      const uncached = rebuild();
      assert.deepEqual(uncached.parsed, expected);
      assert.deepEqual(uncached.fileMap, initial.fileMap);
    }

    finally {
      db.close();
    }
  });
});
