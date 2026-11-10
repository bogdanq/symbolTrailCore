import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { openIndex, readParsedFiles } from "../store.ts";
import { fixture, saveFixture, payloadOf } from "./fixture.ts";

export function rejectsCorruptedCache(): void {
  fixture((root, database) => {
    const db = openIndex(database);

    try {
      saveFixture(db, root);
      const payload = payloadOf(db);
      const unsupported = Buffer.from(payload);
      unsupported[4] = 255;

      const cases = [
        [unsupported, /Неподдерживаемая версия сжатия/],
        [
          Buffer.concat([payload.subarray(0, 5), Buffer.from([255])]),
          /Не удалось распаковать синтаксический кэш/,
        ],
        [Buffer.from("unknown"), /Неизвестный формат синтаксического кэша/],
        [
          Buffer.concat([
            payload.subarray(0, 4),
            Buffer.from([1]),
            deflateRawSync("invalid JSON"),
          ]),
          /Некорректный JSON синтаксического кэша/,
        ],
      ] as const;

      const replace = db.prepare(
        "UPDATE file_parse SET payload = ? WHERE repo = ? AND file = ?",
      );

      for (const [corrupted, expected] of cases) {
        replace.run(
          corrupted,
          "app",
          "entry.ts",
        );

        assert.throws(() => readParsedFiles(db, "app"), expected);
      }
    }

    finally {
      db.close();
    }
  });
}
