import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { API } from "./sync.ts";
import { withFixture } from "../../test/pipeline.ts";

it("resolves lazy handles across rebuilt sources and rejects different node kinds", () => {
  withFixture(
    { "entry.ts": "/** Стабильная декларация. */ export const value = 1;" },
    (root) => {
      const file = path.join(root, "entry.ts");
      const api = new API({ cwd: root });

      try {
        const first = api.updateSnapshot({ openFiles: [file] });
        const project = first.getProjects()[0];
        assert.ok(project);
        const source = project.program.getSourceFile(file);
        assert.ok(source);
        const statement = source.statements[0];
        assert.ok(statement);
        const handle = project.handle(statement);

        assert.equal(handle.resolve(project), statement);
        assert.equal(handle.resolve(), statement);

        fs.writeFileSync(
          file,
          "/** Стабильная декларация. */ export const value = 2;",
        );

        const second = api.updateSnapshot({ openFiles: [file] });
        const nextProject = second.getProjects()[0];
        assert.ok(nextProject);
        const nextSource = nextProject.program.getSourceFile(file);
        assert.ok(nextSource);

        assert.notEqual(source, nextSource);
        assert.equal(handle.resolve(nextProject), nextSource.statements[0]);

        assert.equal(
          handle.index,
          nextProject.handle(nextSource.statements[0]).index,
        );

        fs.writeFileSync(file, "export function value() {}");
        const third = api.updateSnapshot({ openFiles: [file] });
        const changedProject = third.getProjects()[0];
        assert.ok(changedProject);

        assert.equal(handle.resolve(changedProject), undefined);
      }

      finally {
        api.close();
      }
    },
  );
});
