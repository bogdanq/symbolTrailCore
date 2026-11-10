import assert from "node:assert/strict";
import test from "node:test";
import {
  typeMemberDecls,
  typePassThroughDecls,
  typePassThroughParents,
  withQueryRead,
} from "./index";
import type { LoadedIndex } from "../types";

test("пустой индекс сохраняет пустые связи типов внутри чтения", () => {
  const index: LoadedIndex = { meta: { root: "" }, graphs: [] };

  withQueryRead(() => {
    assert.deepEqual(typeMemberDecls(index, "T"), []);

    assert.deepEqual(
      typePassThroughParents(
        index,
        "T",
        "T",
      ),
      [],
    );

    assert.deepEqual(
      typePassThroughDecls(
        index,
        "T",
        "T",
      ),
      [],
    );
  });
});
