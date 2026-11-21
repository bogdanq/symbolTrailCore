import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFileGraph } from "../../src/code-index/file-graph/index.ts";
import { buildRepoIndex } from "../../src/code-index/file-graph/repo/index.ts";
import { createJavascriptPack } from "../../src/code-index/lang/index.ts";
import { withFixture, withRepoFixtures } from "../../src/test/pipeline.ts";

for (const extension of ["js", "ts"]) {
  for (const body of ["", "globalThis.ready = true;", "export {};"]) {
    it(`preserves a side-effect file dependency without exports (${extension}, ${body || "empty"})`, () => {
      const entry = `entry.${extension}`;
      const setup = `setup.${extension}`;
      const source = `import "./${setup}";`;

      const importRange = {
        line: 1,
        column: 1,
        endLine: 1,
        endColumn: source.length + 1,
      };

      withFixture(
        {
          [entry]: source,
          [setup]: body,
        },
        (root) => {
          const { fileMap, parsed } = buildFileGraph(
            root,
            createJavascriptPack(root),
          );

          assert.deepEqual(parsed.get(entry)?.imports, [
            {
              source: `./${setup}`,
              specifiers: ["*"],
              kind: "import",
              line: 1,
              sideEffect: true,
              importRange,
            },
          ]);

          assert.deepEqual(fileMap[entry]?.out, [
            {
              to: setup,
              specifiers: ["*"],
              kind: "import",
              line: 1,
              sideEffect: true,
              importRange,
            },
          ]);

          assert.deepEqual(fileMap[setup]?.in, [
            {
              from: entry,
              specifiers: ["*"],
              kind: "import",
              line: 1,
              sideEffect: true,
              importRange,
            },
          ]);
        },
      );
    });
  }

  for (const clause of ["{ run }", "* as setup"]) {
    it(`keeps side-effect and binding imports separate (${extension}, ${clause})`, () => {
      const entry = `entry.${extension}`;
      const setup = `setup.${extension}`;

      withFixture(
        {
          [entry]: [
            `import "./${setup}";`,
            `import ${clause} from "./${setup}";`,
            `import "./${setup}";`,
          ].join("\n"),
          [setup]: "export function run() {}",
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const outgoing = fileMap[entry]!.out;
          const incoming = fileMap[setup]!.in;

          assert.equal(outgoing.length, 3);
          assert.equal(incoming.length, 3);
          assert.equal(outgoing[0]?.sideEffect, true);
          assert.equal(incoming[0]?.sideEffect, true);
          assert.equal(outgoing[0]?.line, 1);
          assert.equal(incoming[0]?.line, 1);
          assert.equal(outgoing[1]?.sideEffect, undefined);
          assert.equal(incoming[1]?.sideEffect, undefined);
          assert.equal(outgoing[1]?.line, 2);
          assert.equal(outgoing[2]?.sideEffect, true);
          assert.equal(incoming[2]?.sideEffect, true);
          assert.equal(outgoing[2]?.line, 3);
          assert.equal(incoming[2]?.line, 3);

          assert.deepEqual(
            outgoing[1]?.specifiers,
            clause === "{ run }" ? ["run"] : ["*"],
          );
        },
      );
    });
  }

  it(`preserves a side-effect dependency across repositories (${extension})`, () => {
    const entry = `entry.${extension}`;
    const setup = `setup.${extension}`;
    const source = `import "@app/library/${setup}";`;

    const importRange = {
      line: 1,
      column: 1,
      endLine: 1,
      endColumn: source.length + 1,
    };

    withRepoFixtures(
      {
        library: { [setup]: "globalThis.ready = true;" },
        app: { [entry]: source },
      },
      (directories) => {
        const { snapshots } = buildRepoIndex(
          [
            {
              name: "library",
              path: directories.library!,
              alias: "@app/library",
            },
            { name: "app", path: directories.app! },
          ],
          createJavascriptPack,
        );

        assert.deepEqual(snapshots[1]?.fileMap[entry]?.out, [
          {
            to: setup,
            repo: "library",
            specifiers: ["*"],
            kind: "import",
            line: 1,
            sideEffect: true,
            importRange,
          },
        ]);

        assert.deepEqual(snapshots[0]?.fileMap[setup]?.in, [
          {
            from: entry,
            repo: "app",
            specifiers: ["*"],
            kind: "import",
            line: 1,
            sideEffect: true,
            importRange,
          },
        ]);
      },
    );
  });
}
