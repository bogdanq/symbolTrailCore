/** Метка исходника не округляет размер, от которого зависит пропуск индексирования. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { it } from "node:test";
import { fileStampOf } from "./store.ts";

it("возвращает неизвестную метку вместо неточного размера файла", (t) => {
  const stat = fs.statSync("package.json", { bigint: true });

  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  for (const size of [
    BigInt(-1),
    BigInt(Number.MAX_SAFE_INTEGER) + BigInt(2),
  ]) {
    t.mock.method(
      fs,
      "statSync",
      () => ({ ...stat, size }),
    );

    syncBuiltinESMExports();
    assert.equal(fileStampOf("fixture.ts"), null);
  }

  t.mock.method(
    fs,
    "statSync",
    () => ({
      ...stat,
      size: BigInt(Number.MAX_SAFE_INTEGER),
    }),
  );

  syncBuiltinESMExports();

  assert.deepEqual(fileStampOf("fixture.ts"), {
    size: Number.MAX_SAFE_INTEGER,
    mtimeNs: stat.mtimeNs.toString(),
  });
});
