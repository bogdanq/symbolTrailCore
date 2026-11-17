import { takeParsedFactsOf } from "../../parse/resolution-body.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../../../file-graph/build.ts";
import type { RepoIndex } from "../../../file-graph/repo/repo-index.ts";
import { buildFactsMaps } from "../../../fact-graph/builder/build.ts";
import { prepareFactsMaps } from "../../../fact-graph/builder/prepare.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import {
  openIndex,
  readParsedFiles,
  writeRepo,
} from "../../../../sqlite/store.ts";
import { archivedParsedBodyOf } from "../../parse/resolution-body.ts";
import { parseFilesInPool } from "../../parse/parse-pool.ts";
import { buildFactsMapsInParallel } from "../../resolve/resolve.ts";
import { WarmSemanticPool } from "../../resolve/pool/warm-pool.ts";
import { withWarmSemanticPool } from "../../resolve/pool/warm-scope.ts";
import { IndexProgress } from "../../storage/index-progress.ts";
import { assertCatalogsEqual } from "../../resolve/tests/resolve-fixture.ts";
import { runResolveStage } from "./resolve.ts";

for (const extension of ["js", "ts"]) {
  it(`передаёт владение parser body стандартной стадии и сохраняет сырой кэш (${extension})`, async (test) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "resolve-ownership-"));
    const file = `entry.${extension}`;
    const other = `other.${extension}`;

    const pool = new WarmSemanticPool({
      jobs: 2,
      memoryBytes: 2 * 1024 ** 3,
      retain: false,
    });

    test.after(async () => {
      await pool.close();
      fs.rmSync(root, { recursive: true, force: true });
    });

    fs.writeFileSync(
      path.join(root, file),
      [
        "export function deliver(value) {",
        "  const nested = { value };",
        "  return nested.value;",
        "}",
        'export const output = deliver("ok");',
      ].join("\n"),
    );

    fs.writeFileSync(path.join(root, other), "export const marker = 1;");

    const { fileMap, context } = buildFileGraph(
      root,
      createJavascriptPack(root),
    );

    const parsed = (
      await parseFilesInPool([
        { repo: "app", fileId: file, absPath: path.join(root, file) },
        { repo: "app", fileId: other, absPath: path.join(root, other) },
      ])
    ).app!;

    context.parsed = parsed;
    const raw = parsed.get(file)!;
    const originalFacts = raw.facts;
    const originalScopes = raw.scopes;

    const before = structuredClone({
      facts: originalFacts,
      scopes: originalScopes,
    });

    const snapshots = [{ name: "app", path: root, fileMap, context }];
    const expected = buildFactsMaps(snapshots);

    const publicResult = await buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 1 },
    );

    assertCatalogsEqual(publicResult, expected);
    assert.notEqual(publicResult.app![file]!.facts, originalFacts);
    publicResult.app![file]!.facts[0]!.name = "changed public result";
    assert.deepEqual(raw.facts, before.facts);

    const index: RepoIndex = {
      meta: { root, roots: [{ name: "app", path: root }] },
      snapshots,
      parsed: { app: parsed },
      plans: { app: null },
      quiet: { app: false },
    };

    const progress = new IndexProgress({ isTTY: false, write: () => {} });
    const database = path.join(root, "index.sqlite");

    const result = await withWarmSemanticPool(pool, () =>
      runResolveStage(
        index,
        progress,
        database,
        true,
      ),
    );

    assertCatalogsEqual(result.factsByRepo, expected);
    assert.equal(result.factsByRepo.app![file]!.facts, originalFacts);

    assert.equal(
      typeof Object.getOwnPropertyDescriptor(parsed.get(file)!, "facts")?.get,
      "function",
    );

    result.factsByRepo.app![file]!.facts[0]!.name = "changed owned result";

    result.factsByRepo.app![file]!.facts.push({
      ...result.factsByRepo.app![file]!.facts[0]!,
      name: "added owned result",
    });

    assert.ok(originalScopes?.bindings.length);
    originalScopes.bindings[0]!.name = "changed owned scopes";
    assert.deepEqual(parsed.get(file)!.facts, before.facts);
    assert.deepEqual(parsed.get(file)!.scopes, before.scopes);
    assert.notEqual(parsed.get(file)!.facts, originalFacts);
    assert.notEqual(parsed.get(file)!.scopes, originalScopes);

    const cachedFacts = parsed.get(file)!.facts;
    const cachedScopes = parsed.get(file)!.scopes;
    assert.equal(parsed.get(file)!.facts, cachedFacts);
    assert.equal(parsed.get(file)!.scopes, cachedScopes);
    assert.ok(parsed.get(other)!.facts.length);
    assert.notEqual(parsed.get(file)!.facts, cachedFacts);
    assert.notEqual(parsed.get(file)!.scopes, cachedScopes);
    assert.deepEqual(parsed.get(file)!.facts, before.facts);
    assert.deepEqual(parsed.get(file)!.scopes, before.scopes);

    const foreign = parsed.get(other)!;
    const foreignFacts = foreign.facts;

    const mismatched = prepareFactsMaps(snapshots, {
      takeParsedFacts: takeParsedFactsOf,
      resolveOnly: { app: new Set([file]) },
      preparsed: {
        app: new Map([
          [file, { facts: foreignFacts, bindings: [], scopes: foreign.scopes }],
        ]),
      },
    });

    assert.notEqual(mismatched.catalog.app![file]!.facts, foreignFacts);
    assert.deepEqual(mismatched.catalog.app![file]!.facts, foreignFacts);
    mismatched.catalog.app![file]!.facts[0]!.name = "changed mismatched result";
    assert.equal(foreignFacts[0]!.name, "marker");
    assert.deepEqual(parsed.get(file)!.facts, before.facts);
    assert.deepEqual(parsed.get(file)!.scopes, before.scopes);

    const repeated = await withWarmSemanticPool(pool, () =>
      runResolveStage(
        index,
        progress,
        database,
        true,
      ),
    );

    assertCatalogsEqual(repeated.factsByRepo, expected);
    assert.deepEqual(parsed.get(file)!.facts, before.facts);
    assert.deepEqual(parsed.get(file)!.scopes, before.scopes);

    const syntax = Object.fromEntries(parsed);
    const archive = archivedParsedBodyOf(syntax[file]!);
    assert.ok(archive);

    for (const field of ["facts", "scopes"]) {
      Object.defineProperty(
        syntax[file]!,
        field,
        {
          configurable: true,
          enumerable: true,
          get() {
            throw new Error("Публикация не должна распаковывать архив тела");
          },
        },
      );
    }

    const db = openIndex(database);

    try {
      writeRepo(
        db,
        "app",
        {
          fileMap,
          factsMap: expected.app!,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
          syntax,
        },
        { root, at: "test", configuration: {} },
      );

      const stored = readParsedFiles(db, "app").get(file)!;
      assert.deepEqual(stored.facts, before.facts);
      assert.deepEqual(stored.scopes, before.scopes);

      const row = db
        .prepare("SELECT payload FROM file_parse WHERE repo = ? AND file = ?")
        .get("app", file) as { payload: unknown };

      assert.ok(Buffer.isBuffer(row.payload));
      assert.equal(row.payload[4], 3);
      const headerEnd = 9 + row.payload.readUInt32LE(5);
      assert.deepEqual(row.payload.subarray(headerEnd), Buffer.from(archive));

      const broken = Buffer.concat([
        row.payload.subarray(0, headerEnd),
        Buffer.from([255, 255]),
      ]);

      db.prepare(
        "UPDATE file_parse SET payload = ? WHERE repo = ? AND file = ?",
      ).run(
        broken,
        "app",
        file,
      );

      const lazy = readParsedFiles(
        db,
        "app",
        { metadataOnly: true },
      ).get(file)!;

      assert.deepEqual(lazy.draft, raw.draft);
      assert.deepEqual(lazy.imports, raw.imports);

      assert.throws(
        () => lazy.facts,
        /Не удалось распаковать синтаксический кэш/,
      );

      assert.throws(
        () => lazy.scopes,
        /Не удалось распаковать синтаксический кэш/,
      );

      assert.throws(
        () => readParsedFiles(db, "app"),
        /Не удалось распаковать синтаксический кэш/,
      );
    }

    finally {
      db.close();
    }
  });
}
