import assert from "node:assert/strict";
import * as fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { API } from "../sync.ts";
import { buildFileGraph } from "../../file-graph/build.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildFactsMapsInParallel } from "../../run/resolve/resolve.ts";
import { fixture } from "./session-fixture.ts";

it("selects each containing nearest config, keeps excluded files inferred and refreshes options", (test) => {
  const { root, configure } = fixture(test);
  const api = new API({ cwd: root });
  test.after(() => api.close());

  const files = ["a/entry.ts", "b/entry.ts", "a/excluded.ts"].map((file) =>
    path.join(root, file),
  );

  const first = api.updateSnapshot({ openFiles: files });
  assert.equal(first.getProjects().length, 3);

  assert.equal(
    first.getDefaultProjectForFile(files[0]!)?.configFileName,
    path.join(root, "a/tsconfig.json"),
  );

  assert.equal(
    first.getDefaultProjectForFile(files[1]!)?.configFileName,
    path.join(root, "b/tsconfig.json"),
  );

  assert.equal(
    first.getDefaultProjectForFile(files[2]!)?.configFileName,
    path.join(root, "inferred.json"),
  );

  configure("b", "first.ts");
  const second = api.updateSnapshot({ openFiles: files });
  first.dispose();
  assert.equal(second.id, 2);
  assert.equal(second.getProjects().length, 3);
  assert.throws(() => first.getProjects(), /disposed/);
  const entry = files[1]!;
  const project = second.getDefaultProjectForFile(entry)!;
  const source = fs.readFileSync(entry, "utf8");

  const symbol = project.checker.getSymbolAtPosition(
    entry,
    source.lastIndexOf("pick()"),
  )!;

  const provider = project.checker.getAliasedSymbol(symbol);
  assert.equal(provider.declarations[0]?.path, path.join(root, "b/first.ts"));
});

it("resolves public facts using separate nested project path mappings", async (test) => {
  const { root, configure } = fixture(test);

  const build = async () => {
    const graph = buildFileGraph(root, createJavascriptPack(root));

    return (
      await buildFactsMapsInParallel(
        [{ name: "app", path: root, fileMap: graph.fileMap }],
        undefined,
        { jobs: 1 },
      )
    ).app!;
  };

  const initial = await build();

  const call = (facts: typeof initial, file: string) =>
    facts[file]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "pick",
    );

  assert.equal(call(initial, "a/entry.ts")?.origin?.file, "a/first.ts");
  assert.equal(call(initial, "b/entry.ts")?.origin?.file, "b/second.ts");
  configure("b", "first.ts");
  const changed = await build();
  assert.equal(call(changed, "a/entry.ts")?.origin?.file, "a/first.ts");
  assert.equal(call(changed, "b/entry.ts")?.origin?.file, "b/first.ts");
});

it("selects a referenced configured project containing a file excluded by its ancestor", (test) => {
  const { root } = fixture(test);
  fs.mkdirSync(path.join(root, "config"));
  fs.writeFileSync(path.join(root, "loose.ts"), "export const value = 1;\n");

  fs.writeFileSync(
    path.join(root, "config/tsconfig.json"),
    JSON.stringify({
      compilerOptions: { noEmit: true, types: [] },
      files: ["../loose.ts"],
    }),
  );

  fs.writeFileSync(
    path.join(root, "tsconfig.json"),
    JSON.stringify({
      files: [],
      references: [{ path: "./config" }],
    }),
  );

  const api = new API({ cwd: root });
  test.after(() => api.close());
  const file = path.join(root, "loose.ts");
  const snapshot = api.updateSnapshot({ openFiles: [file] });
  assert.equal(snapshot.getProjects().length, 1);

  assert.equal(
    snapshot.getDefaultProjectForFile(file)?.configFileName,
    path.join(root, "config/tsconfig.json"),
  );
});
