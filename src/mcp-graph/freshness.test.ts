import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  openIndex,
  readPublication,
  writeRepo,
  type RepoMaps,
} from "../sqlite/store";
import { publishIndex } from "../sqlite/store";
import { withImmediate } from "../sqlite/store";
import { graphFromMaps } from "./load";
import { answerView, contextualCard, restartCard } from "./answer-context";
import { cachedModel, cardBuildCount } from "./facts-query/model-cache";
import { resolutionInputs } from "../code-index/file-graph/watch";
import { selectIndexChange } from "../code-index/run/snapshot/changes";
import { runCardTool } from "./dispatch";

describe("published snapshot / bound pages", () => {
  it("publishes only committed writes, including selective writes, not rolled back state", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "publication-"));
    const db = openIndex(path.join(root, "index.sqlite"));

    const maps: RepoMaps = {
      fileMap: {},
      factsMap: {},
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    try {
      assert.equal(readPublication(db), undefined);

      writeRepo(
        db,
        "app",
        maps,
        { root, at: "one" },
      );

      const first = readPublication(db)!;

      assert.throws(
        () =>
          withImmediate(db, () => {
            db.prepare("UPDATE repo SET at = 'bad' WHERE name = 'app'").run();
            publishIndex(db);
            throw Error("abort");
          }),
        /abort/,
      );

      assert.equal(readPublication(db), first);

      assert.equal(
        (
          db.prepare("SELECT at FROM repo WHERE name = 'app'").get() as {
            at: string;
          }
        ).at,
        "one",
      );

      writeRepo(
        db,
        "app",
        maps,
        { root, at: "two" },
        { files: [], edges: [], exports: [], blame: [] },
      );

      assert.notEqual(readPublication(db), first);
    }

    finally {
      db.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("checks resolution config at indexing time, including restored inputs", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "resolution-inputs-"));
    const configuration = resolutionInputs(root);
    const previous = { headSha: "", files: {}, configuration };

    try {
      assert.deepEqual(resolutionInputs(root), configuration);
      const config = path.join(root, "tsconfig.json");

      fs.writeFileSync(
        config,
        '{"compilerOptions":{"paths":{"@/*":["other/*"]}}}',
      );

      assert.deepEqual(
        selectIndexChange({
          root,
          extensions: [".js"],
          prev: previous,
          storedBlame: [],
        }),
        {
          kind: "delta",
          parse: [],
          fileIds: [],
          plan: {
            files: [],
            resolve: [],
            edges: [],
            exports: [],
            blame: [],
            stamps: [],
          },
        },
      );

      fs.rmSync(config);
      assert.deepEqual(resolutionInputs(root), configuration);
      fs.mkdirSync(path.join(root, "src"));

      assert.deepEqual(
        selectIndexChange({
          root,
          extensions: [".js"],
          prev: previous,
          storedBlame: [],
        }),
        {
          kind: "delta",
          parse: [],
          fileIds: [],
          plan: {
            files: [],
            resolve: [],
            edges: [],
            exports: [],
            blame: [],
            stamps: [],
          },
        },
      );
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps models within a generation and rejects the removed external view", async () => {
    const graph = graphFromMaps(
      {},
      {},
      { root: "unit", world: "unit", version: "one" },
    );

    const args = { file: "a.js", symbol: "foo" };

    const model = () => ({ id: Math.random() });

    const first = cachedModel(
      graph,
      "callers",
      args,
      model,
    );

    assert.equal(
      cachedModel(
        graph,
        "callers",
        { ...args, more: "all" },
        model,
      ),
      first,
    );

    assert.equal(cardBuildCount(graph), 1);

    const view = answerView(
      graph,
      "callers",
      args,
    );

    assert.equal(
      answerView(
        graph,
        "callers",
        { ...args, more: "all" },
      ),
      view,
    );

    assert.notEqual(
      answerView(
        graph,
        "callers",
        { ...args, repo: "other" },
      ),
      view,
    );

    const cycleView = answerView(
      graph,
      "cycles",
      {},
    );

    const valid = await runCardTool(
      graph,
      "cycles",
      { queries: [{ view: cycleView }] },
    );

    assert.match(valid, /^invalid-input:/);

    assert.match(
      await runCardTool(
        graph,
        "cycles",
        { queries: [{ file: "other.js", view: cycleView }] },
      ),
      /^invalid-input:/,
    );

    assert.match(
      await runCardTool(
        graph,
        "dead",
        { queries: [{ src: ".", view: cycleView }] },
      ),
      /^invalid-input:/,
    );

    assert.match(
      await runCardTool(
        graph,
        "cycles",
        { queries: [{ repo: "other", view: cycleView }] },
      ),
      /^invalid-input:/,
    );

    const builds = cardBuildCount(graph);
    graph.meta.version = "two";

    assert.match(
      await runCardTool(
        graph,
        "cycles",
        { queries: [{ view: cycleView }] },
      ),
      /^invalid-input:/,
    );

    assert.notEqual(
      answerView(
        graph,
        "callers",
        args,
      ),
      view,
    );

    assert.notEqual(
      cachedModel(
        graph,
        "callers",
        args,
        model,
      ),
      first,
    );

    assert.equal(cardBuildCount(graph), builds + 1);

    assert.match(
      restartCard("callers", { ...args, more: "all" }),
      /do not merge pages/,
    );
  });

  it("emits complete transitions without view and preserves ordinary card bodies", () => {
    assert.equal(
      contextualCard(
        "map",
        {},
        "no-semantic",
      ),
      "no-semantic",
    );

    assert.equal(
      contextualCard(
        "cycles",
        {},
        "cycles 0",
      ),
      "cycles 0",
    );

    assert.equal(
      contextualCard(
        "map",
        { prefix: "src" },
        'map src\nnext callers({ file: "a.js", symbol: "foo" })',
      ),
      'map src\nopen callers({ queries: [{ file: "a.js", symbol: "foo" }] })',
    );

    const page = contextualCard(
      "map",
      { prefix: "src" },
      "map src\nmore doors 16",
    );

    assert.match(page, /page map\(/);
    assert.doesNotMatch(page, /view:/);

    const caller = contextualCard(
      "callers",
      { file: "a.js", symbol: "foo", repo: "app" },
      'foo\nnext callers({ file: "a.js", symbol: "foo", more: "all" })',
    );

    assert.match(caller, /page callers/);
    assert.match(caller, /repo: "app"/);
    assert.doesNotMatch(caller, /view:/);
  });
});
