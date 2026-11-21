import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromSources } from "../../../prepared-delivery/fixture.ts";
import { withFiles } from "../fixture.ts";
import { commit } from "./tests/fixture.ts";

for (const file of [
  "обычный.js",
  'quoted"name.js',
  "back\\slash.js",
  "tab\tname.js",
  "line\nname.js",
  "folder b/nested name.js",
]) {
  it(`review retains a changed Git path ${JSON.stringify(file)}`, () => {
    const before = "function selected() {\n  return 1;\n}\n";

    return withFiles({ [file]: before }, async (root, absolute) => {
      commit(root);
      const graph = graphFromSources(root, { [file]: before });

      writeFileSync(absolute[file]!, before.replace("1;", "2;"));

      const text = await runCardTool(
        graph,
        "review",
        { queries: [{ files: [file] }] },
      );

      assert.match(text, /^diff --git /);
      assert.match(text, /-  return 1;/);
      assert.match(text, /\+  return 2;/);
      assert.doesNotMatch(text, /no-diff|review-error/);
    });
  });
}

for (const file of ["обычный.js", "folder b/nested name.js"]) {
  it(`review retains a mode-only Git diff for ${JSON.stringify(file)}`, () => {
    const source = "function selected() {\n  return 1;\n}\n";

    return withFiles({ [file]: source }, async (root, absolute) => {
      commit(root);
      const graph = graphFromSources(root, { [file]: source });

      execFileSync(
        "git",
        ["config", "core.filemode", "true"],
        { cwd: root, stdio: "ignore" },
      );

      chmodSync(absolute[file]!, 0o755);

      const text = await runCardTool(
        graph,
        "review",
        { queries: [{ files: [file] }] },
      );

      assert.match(text, /^diff --git /);
      assert.match(text, /old mode 100644\nnew mode 100755/);
      assert.doesNotMatch(text, /no-diff|review-error|@@/);
    });
  });
}

it("review keeps machine-readable Git headers despite local display settings", () => {
  const file = "target.js";
  const before = "function selected() {\n  return 1;\n}\n";

  return withFiles({ [file]: before }, async (root, absolute) => {
    commit(root);
    const graph = graphFromSources(root, { [file]: before });

    for (const [key, value] of [
      ["diff.noprefix", "true"],
      ["diff.mnemonicPrefix", "true"],
      ["color.ui", "always"],
    ]) {
      execFileSync(
        "git",
        ["config", key!, value!],
        { cwd: root, stdio: "ignore" },
      );
    }

    writeFileSync(absolute[file]!, before.replace("1;", "2;"));

    const text = await runCardTool(
      graph,
      "review",
      { queries: [{ files: [file] }] },
    );

    assert.match(text, /^diff --git a\/target\.js b\/target\.js/);
    assert.match(text, /\+  return 2;/);
    assert.doesNotMatch(text, /no-diff|\u001b/);
  });
});
