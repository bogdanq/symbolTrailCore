import { inspect } from "./session-inspect.ts";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { API } from "../sync.ts";
import { fixture } from "./session-fixture.ts";

it("reuses unchanged syntax while fresh checkers observe provider edits and config retargets", (test) => {
  const { root, configure } = fixture(test);
  const entry = path.join(root, "b/entry.ts");
  const provider = path.join(root, "b/second.ts");
  const initialText = "export function pick() { return { original: 1 }; }\n";
  fs.writeFileSync(provider, initialText);
  const api = new API({ cwd: root });
  test.after(() => api.close());

  const first = api.updateSnapshot({ openFiles: [entry] });
  const initial = inspect(first, entry);
  const initialProvider = initial.project.program.getSourceFile(provider);
  assert.deepEqual(initial.properties, ["original"]);

  fs.writeFileSync(
    provider,
    "export function pick() { return { replacement: 2 }; }\n",
  );

  const second = api.updateSnapshot({ openFiles: [entry] });
  const edited = inspect(second, entry);
  assert.equal(edited.source, initial.source);
  assert.notEqual(edited.project.program.raw, initial.project.program.raw);
  assert.notEqual(edited.project.rawChecker, initial.project.rawChecker);

  assert.notEqual(
    edited.project.program.getSourceFile(provider),
    initialProvider,
  );

  assert.deepEqual(edited.properties, ["replacement"]);
  fs.unlinkSync(provider);
  configure("b", "first.ts");

  fs.writeFileSync(
    path.join(root, "b/first.ts"),
    "export function pick() { return { retargeted: 3 }; }\n",
  );

  const third = api.updateSnapshot({ openFiles: [entry] });
  const retargeted = inspect(third, entry);
  assert.equal(retargeted.target, path.join(root, "b/first.ts"));
  assert.deepEqual(retargeted.properties, ["retargeted"]);
  assert.equal(retargeted.project.program.getSourceFile(provider), undefined);
  const fresh = new API({ cwd: root });
  test.after(() => fresh.close());
  const rebuilt = inspect(fresh.updateSnapshot({ openFiles: [entry] }), entry);
  assert.deepEqual(retargeted.properties, rebuilt.properties);
  assert.equal(retargeted.target, rebuilt.target);
  api.close();
  assert.throws(() => api.updateSnapshot(), /closed/);
});
