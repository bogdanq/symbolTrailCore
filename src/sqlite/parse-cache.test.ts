/** Сжатый синтаксический кэш проверяется через публичные операции SQLite. */
import { describe, it } from "node:test";
import { preservesCompressedSyntax } from "./parse-cache-tests/preservesCompressedSyntax.ts";
import { rejectsCorruptedCache } from "./parse-cache-tests/rejectsCorruptedCache.ts";
import { readsLazyMetadata } from "./parse-cache-tests/readsLazyMetadata.ts";
import { filtersStaleCache } from "./parse-cache-tests/filtersStaleCache.ts";

describe("синтаксический кэш SQLite", () => {
  it(
    "сохраняет сжатый разбор JS и TS и восстанавливает его после открытия базы",
    preservesCompressedSyntax,
  );

  it(
    "отличает повреждённый кэш и неизвестную версию от отсутствующего результата",
    rejectsCorruptedCache,
  );

  it(
    "читает метаданные без распаковки фактов и поддерживает прежний payload",
    readsLazyMetadata,
  );

  it(
    "сохраняет фильтрацию устаревшей версии и хеша до декодирования кэша",
    filtersStaleCache,
  );
});
