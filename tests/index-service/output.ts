import assert from "node:assert/strict";
import path from "node:path";
import type { TestContext } from "node:test";
import type { createIndexService } from "../../src/code-index/run/service/client.ts";
import type { IndexRequest } from "../../src/code-index/run/service/types.ts";
import {
  countStoredFiles,
  indexDbRelative,
  openIndexRead,
  readFactsMap,
} from "../../src/sqlite/store.ts";

export function profiles(output: string, prefix: string) {
  return output
    .split("\n")
    .filter((line) => line.startsWith(prefix))
    .map((line) => {
      const value: unknown = JSON.parse(line.slice(prefix.length));
      assert.ok(value && typeof value === "object");

      return value as Record<string, unknown>;
    });
}

export async function capture(test: TestContext, action: () => Promise<void>) {
  const lines: string[] = [];
  const write = process.stdout.write;

  const log = test.mock.method(
    console,
    "log",
    (...values: unknown[]) => {
      lines.push(`${values.map(String).join(" ")}\n`);
    },
  );

  const stdout = test.mock.method(
    process.stdout,
    "write",
    (text: string | Uint8Array, ...parameters: unknown[]) => {
      if (typeof text !== "string")
        return Reflect.apply(
          write,
          process.stdout,
          [text, ...parameters],
        );

      lines.push(text);

      return true;
    },
  );

  const stderr = test.mock.method(
    process.stderr,
    "write",
    () => true,
  );

  try {
    await action();

    return lines.join("");
  }

  finally {
    log.mock.restore();
    stdout.mock.restore();
    stderr.mock.restore();
  }
}

export async function serviceOutput(
  service: ReturnType<typeof createIndexService>,
  request: IndexRequest,
): Promise<string> {
  const chunks: string[] = [];

  await service.index(request, {
    onEvent(event) {
      if (event.type === "output" && event.stream === "stdout")
        chunks.push(event.text);
    },
  });

  return chunks.join("");
}

export function stored(
  directory: string,
  world: string,
  roots: { name: string }[],
) {
  const db = openIndexRead(path.resolve(directory, indexDbRelative(world)));

  try {
    return {
      files: countStoredFiles(db),
      facts: Object.fromEntries(
        roots.map(({ name }) => [name, readFactsMap(db, name)]),
      ),
    };
  }

  finally {
    db.close();
  }
}
