import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { API } from "../src/code-index/ts-runtime/sync.ts";
import type { FactsMap } from "../src/code-index/fact-graph";
import type { SnapshotWork } from "../src/code-index/run/snapshot";

export function typeRoots(directory: string, library: string) {
  const roots = ["lib", "app"].map((name) => ({
    name,
    path: path.join(directory, name),
  }));

  for (const root of roots) {
    fs.mkdirSync(root.path);

    fs.writeFileSync(
      path.join(root.path, "index.ts"),
      root.name === "lib"
        ? library
        : 'import { foo } from "lib";\nfoo().bar();',
    );
  }

  return roots;
}

export function trackTypeSessions(
  test: TestContext,
  roots: ReturnType<typeof typeRoots>,
) {
  const updateSnapshot = API.prototype.updateSnapshot;
  const opened = new Map<string, number>();

  test.mock.method(
    API.prototype,
    "updateSnapshot",
    function (this: API, parameters: Parameters<API["updateSnapshot"]>[0]) {
      const file = parameters?.openFiles?.[0];

      if (typeof file === "string") {
        const root = roots.find((candidate) =>
          file.startsWith(`${candidate.path}/`),
        );

        if (root) opened.set(root.name, (opened.get(root.name) ?? 0) + 1);
      }

      return updateSnapshot.call(this, parameters);
    },
  );

  return opened;
}

export function assertLocalLibraryBindings(factsMap: FactsMap): void {
  const facts = factsMap["index.ts"]?.facts;
  assert.ok(facts);

  const bar = facts.find((fact) => fact.role === "decl" && fact.name === "bar");

  const key = facts.find(
    (fact) => fact.name === "bar" && fact.referenceKind === "property-key",
  );

  const value = facts.find(
    (fact) =>
      fact.role === "ref" && fact.name === "bar" && fact.referenceKind == null,
  );

  assert.ok(bar);
  assert.ok(key);
  assert.ok(value);
  assert.equal(key.origin, undefined);
  assert.equal(key.lib, undefined);
  assert.deepEqual(value.origin, { file: "index.ts", symbol: bar.symbol });
  assert.equal(value.originResolution?.source, "local");
}

export function assertResolvedApplication(work: SnapshotWork): void {
  const call = work.factsMap["index.ts"]?.facts.find(
    (fact) => fact.role === "call" && fact.name === "bar",
  );

  assert.ok(call);
  assert.equal(call.origin?.repo, "lib");
  assert.ok(call.origin?.symbol);
  assert.ok(work.phases.tscMs > 0, "parent TSC time belongs in the report");
  assert.equal(work.phases.resolveFiles, 1);
}

export function assertPublishedTiming(
  output: string[],
  progress: string[],
  elapsed: number,
): void {
  const text = progress.join("");
  assert.equal(text.match(/tsc app start/g)?.length, 1);
  assert.ok(text.indexOf("tsc app start") > text.indexOf("file-map ready"));

  const application = output.find((line) => line.startsWith("phases app "));

  const total = output.find((line) => line.startsWith("phases total "));

  assert.ok(application);
  assert.ok(total);
  assert.match(application, /resolve 1 files$/);
  const seconds = Number(total.match(/([\d.]+)s$/)?.[1]);
  assert.ok(Number.isFinite(seconds));
  assert.ok(Math.abs(seconds * 1000 - elapsed) < 150);
}
