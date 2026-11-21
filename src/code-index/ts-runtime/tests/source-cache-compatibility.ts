import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { API } from "../sync.ts";
import { BoundedSourceCache } from "../session/source-cache.ts";
import { fixture } from "./source-cache-fixture.ts";

it("does not reuse syntax across incompatible module detection modes", (test) => {
  const { root } = fixture(test);
  const entry = path.join(root, "global.ts");
  fs.writeFileSync(entry, "const shared = 1;");
  fs.writeFileSync(path.join(root, "other.ts"), "const shared = 2;");
  const cache = new BoundedSourceCache();

  const open = (mode: string) => {
    const configFile = path.join(root, `${mode}.json`);

    fs.writeFileSync(
      configFile,
      JSON.stringify({
        compilerOptions: { noLib: true, types: [], moduleDetection: mode },
        files: ["global.ts", "other.ts"],
      }),
    );

    const api = new API({ cwd: root, configFile, sourceCache: cache });
    test.after(() => api.close());

    const project = api
      .updateSnapshot({ openFiles: [entry] })
      .getProjects()[0]!;

    const result = {
      source: project.program.getSourceFile(entry),
      diagnostics: project.program.raw.getSemanticDiagnostics(),
    };

    api.close();

    return result;
  };

  const legacy = open("legacy");
  const forced = open("force");
  assert.notEqual(forced.source, legacy.source);
  assert.ok(legacy.diagnostics.some((diagnostic) => diagnostic.code === 2451));
  assert.ok(!forced.diagnostics.some((diagnostic) => diagnostic.code === 2451));
});

for (const [bytes, entries] of [
  [0, 512],
  [64 * 1024 * 1024, 1],
]) {
  it(`evicts cached syntax within its byte and entry limits (${bytes}, ${entries})`, (test) => {
    const { root } = fixture(test);
    const cache = new BoundedSourceCache(bytes, entries);

    const open = (name: string) => {
      const file = path.join(root, `${name}.ts`);
      const configFile = path.join(root, "isolated.json");

      fs.writeFileSync(
        configFile,
        JSON.stringify({
          compilerOptions: { noLib: true, types: [] },
          files: [`${name}.ts`],
        }),
      );

      const api = new API({ cwd: root, configFile, sourceCache: cache });
      test.after(() => api.close());

      const source = api
        .updateSnapshot({ openFiles: [file] })
        .getProjects()[0]!
        .program.getSourceFile(file);

      api.close();

      return source;
    };

    const first = open("first");
    open("second");
    assert.notEqual(open("first"), first);
  });
}
