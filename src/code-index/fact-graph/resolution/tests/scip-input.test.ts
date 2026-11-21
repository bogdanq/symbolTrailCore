/** Неисправный внешний индекс даёт диагностируемую ошибку вместо молчаливого fallback. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import { ScipInputError } from "../../scip/input.ts";

for (const input of [
  "{",
  '{"documents":"invalid"}',
  '{"documents":[{"occurrences":[{"range":[-1,0]}]}]}',
]) {
  it(`reports invalid SCIP input through the index entry point (${input})`, () => {
    withFixture(
      {
        "entry.js": "export function inspect(value) { return value.run(); }",
        "index.scip.json": input,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        assert.throws(
          () => buildFactsMap(fileMap),
          (error: unknown) => {
            assert.ok(error instanceof ScipInputError);
            assert.match(error.message, /index\.scip\.json/);
            assert.ok(error.cause instanceof Error);

            return true;
          },
        );
      },
    );
  });
}
