import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { PersistentTscSessions } from "../../fact-graph/semantic/persistent-session.ts";
import { fixture } from "./source-cache-fixture.ts";
import { inspect } from "./session-inspect.ts";

for (const extension of ["js", "ts"]) {
  it(`reuses worker syntax across owners while project checkers resolve different paths (${extension})`, (test) => {
    const { root, entry } = fixture(test, extension);
    const sessions = new PersistentTscSessions(1);
    test.after(() => sessions.close());

    sessions.configure(
      "project-owners-v1",
      "pinned",
      true,
      false,
    );

    const open = (name: string) => {
      const session = sessions.open(
        root,
        undefined,
        {
          key: name,
          cwd: root,
          configFile: path.join(root, `${name}.json`),
          openFiles: [entry],
        },
      );

      const result = inspect(session.update([entry]), entry);
      session.release();

      return result;
    };

    const first = open("first");
    const second = open("second");
    assert.equal(second.source, first.source);
    assert.notEqual(second.project.program.raw, first.project.program.raw);
    assert.notEqual(second.project.rawChecker, first.project.rawChecker);
    assert.equal(first.target, path.join(root, `first.${extension}`));
    assert.equal(second.target, path.join(root, `second.${extension}`));
    assert.deepEqual(first.properties, ["first"]);
    assert.deepEqual(second.properties, ["second"]);
    assert.equal(sessions.statistics.retainedApis, 1);
    assert.ok(sessions.statistics.astReused > 0);
    sessions.close();
    const restarted = open("first");
    assert.notEqual(restarted.source, first.source);
    assert.deepEqual(restarted.properties, ["first"]);
  });
}
