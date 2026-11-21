import assert from "node:assert/strict";
import { it } from "node:test";
import { Worker } from "node:worker_threads";
import { buildRepoIndexAsync } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildFactsMaps } from "../../fact-graph/builder/build.ts";
import { buildFactsMapsInParallel } from "./resolve.ts";
import { WarmSemanticPool } from "./pool/warm-pool.ts";
import { withWarmSemanticPool } from "./pool/warm-scope.ts";
import { fixtureRepos, assertCatalogsEqual } from "./tests/resolve-fixture.ts";
import { takeParsedFactsOf } from "../parse/resolution-body.ts";
import { parseFilesInPool } from "../parse/parse-pool.ts";

for (const extension of ["js", "ts"]) {
  it(`сохраняет цели и сырой кэш при упаковке начального контекста (${extension})`, async (test) => {
    const filler = Array.from(
      { length: 300 },
      (_, index) => `export function value${index}() { return ${index}; }`,
    ).join("\n");

    const roots = fixtureRepos(test, {
      app: {
        [`service.${extension}`]:
          "export class Service { run() { return 1; } }\n" + filler,
        [`entry.${extension}`]:
          `import { Service } from "./service.${extension}";\n` +
          "export const result = new Service().run();",
      },
    });

    const index = await buildRepoIndexAsync(
      [{ name: "app", path: roots.app! }],
      createJavascriptPack,
      undefined,
      { blame: false, parseFiles: parseFilesInPool },
    );

    const expected = buildFactsMaps(index.snapshots);
    const syntax = index.snapshots[0]!.context!.parsed!;

    const raw = new Map(
      [...syntax].map(([id, parsed]) => [
        id,
        structuredClone({ facts: parsed.facts, scopes: parsed.scopes }),
      ]),
    );

    const original = Worker.prototype.postMessage;
    let packed = 0;

    test.mock.method(
      Worker.prototype,
      "postMessage",
      function (this: Worker, message: unknown, ...args: unknown[]) {
        if (
          message &&
          typeof message === "object" &&
          "type" in message &&
          message.type === "init" &&
          "context" in message &&
          message.context &&
          typeof message.context === "object" &&
          "packedDeclarations" in message.context
        )
          packed += 1;

        return Reflect.apply(
          original,
          this,
          [message, ...args],
        );
      },
    );

    const pool = new WarmSemanticPool({
      jobs: 2,
      memoryBytes: 2 * 1024 ** 3,
      retain: false,
    });

    try {
      const actual = await withWarmSemanticPool(pool, () =>
        buildFactsMapsInParallel(
          index.snapshots,
          { takeParsedFacts: takeParsedFactsOf },
          { jobs: 2 },
        ),
      );

      assertCatalogsEqual(actual, expected);

      assert.ok(
        packed > 0,
        "Штатный TS-поток должен получить упакованный контекст",
      );

      const call = actual.app![`entry.${extension}`]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "run",
      );

      assert.equal(call?.origin?.file, `service.${extension}`);

      for (const [id, before] of raw) {
        const parsed = syntax.get(id)!;

        assert.deepEqual(
          { facts: parsed.facts, scopes: parsed.scopes },
          before,
        );
      }
    }

    finally {
      await pool.close();
    }
  });
}
