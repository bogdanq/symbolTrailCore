/** Импортные binding доступны через входящие связи context в карты, SQLite и новый CLI-процесс. */
import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { assertBindingCallers } from "./import-binding-callers/checks.ts";
import { importedCallersFixture } from "./import-binding-callers/fixture.ts";
import {
  assertCliCallers,
  prepareCliRuntime,
  withStoredCallers,
} from "./import-binding-callers/runtime.ts";

for (const extension of ["js", "ts"]) {
  it(`finds imported callable, enum and namespace bindings (${extension})`, (test) => {
    const { file, root, graph } = importedCallersFixture(test, extension);

    const expected = assertBindingCallers(
      graph,
      file,
      extension,
    );

    const runtime = path.join(root, "runtime");

    withStoredCallers(
      graph,
      runtime,
      (sql) => {
        assert.deepEqual(
          assertBindingCallers(
            sql,
            file,
            extension,
          ),
          expected,
        );
      },
    );

    prepareCliRuntime(runtime);
    assertCliCallers(runtime, file);
  });
}
