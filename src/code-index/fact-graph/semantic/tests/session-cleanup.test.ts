import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { API, Snapshot } from "../../../ts-runtime/sync.ts";
import { openTscSession } from "../session.ts";

it("closes the API when disposing an empty project snapshot fails", (test) => {
  const failure = new Error("snapshot disposal failed");
  let closed = 0;

  test.mock.method(
    Snapshot.prototype,
    "getDefaultProjectForFile",
    () => undefined,
  );

  test.mock.method(
    Snapshot.prototype,
    "getProjects",
    () => [],
  );

  test.mock.method(
    Snapshot.prototype,
    "dispose",
    () => {
      throw failure;
    },
  );

  test.mock.method(
    API.prototype,
    "close",
    () => {
      closed += 1;
    },
  );

  withFixture({ "entry.ts": "export const value = 1;" }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

    assert.throws(
      () => openTscSession(fileMap),
      (error) => error === failure,
    );
  });

  assert.equal(closed, 1);
});
