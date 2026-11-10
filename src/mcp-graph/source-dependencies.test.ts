import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import {
  sourceDependenciesCurrent,
  withSourceDependencies,
} from "./source-dependencies.ts";
import { sourceFingerprint, sourceText, withSourceRead } from "./snippet.ts";

async function withFile(
  run: (file: string) => void | Promise<void>,
): Promise<void> {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "source-deps-"));
  const file = path.join(directory, "input.txt");

  try {
    await run(file);
  }

  finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

it("captures cached source reads and validates fresh UTF-8 contents", () =>
  withFile(async (file) => {
    fs.writeFileSync(file, "первый");

    const captured = await withSourceRead(async () => {
      assert.equal(sourceText(file), "первый");
      fs.writeFileSync(file, "второй");

      return withSourceDependencies(async () => {
        await Promise.resolve();
        assert.equal(sourceFingerprint(file), hash("первый"));

        return sourceText(file);
      });
    });

    assert.equal(captured.value, "первый");
    assert.deepEqual(captured.dependencies, [{ file, hash: hash("первый") }]);

    assert.equal(
      sourceDependenciesCurrent(captured.dependencies, sourceFingerprint),
      false,
    );

    fs.writeFileSync(file, "первый");

    assert.equal(
      withSourceRead(() =>
        sourceDependenciesCurrent(captured.dependencies, sourceFingerprint),
      ),
      true,
    );
  }));

it("captures missing and unreadable sources and invalidates when they appear", () =>
  withFile(async (file) => {
    const missing = await withSourceDependencies(() => sourceText(file));

    assert.equal(missing.value, undefined);
    assert.deepEqual(missing.dependencies, [{ file, hash: undefined }]);

    assert.equal(
      sourceDependenciesCurrent(missing.dependencies, sourceFingerprint),
      true,
    );

    fs.mkdirSync(file);

    const unreadable = await withSourceDependencies(() => sourceText(file));

    assert.deepEqual(unreadable.dependencies, missing.dependencies);
    fs.rmdirSync(file);
    fs.writeFileSync(file, "created");

    assert.equal(
      sourceDependenciesCurrent(missing.dependencies, sourceFingerprint),
      false,
    );

    const present = await withSourceDependencies(() => sourceText(file));

    fs.unlinkSync(file);

    assert.equal(
      sourceDependenciesCurrent(present.dependencies, sourceFingerprint),
      false,
    );
  }));

it("keeps conflicting observations without caching a missing source", () =>
  withFile(async (file) => {
    const captured = await withSourceDependencies(() =>
      withSourceRead(() => {
        assert.equal(sourceText(file), undefined);
        fs.writeFileSync(file, "created");

        return sourceText(file);
      }),
    );

    assert.equal(captured.value, "created");

    assert.deepEqual(captured.dependencies, [
      { file, hash: undefined },
      { file, hash: hash("created") },
    ]);

    assert.equal(
      sourceDependenciesCurrent(captured.dependencies, sourceFingerprint),
      false,
    );
  }));

it("isolates parallel captures and includes nested dependencies in the parent", () =>
  withFile(async (file) => {
    const second = `${file}.second`;
    fs.writeFileSync(file, "first");
    fs.writeFileSync(second, "second");

    const [firstCapture, secondCapture] = await Promise.all([
      withSourceDependencies(async () => {
        await Promise.resolve();

        return sourceText(file);
      }),
      withSourceDependencies(async () => {
        await Promise.resolve();

        return sourceText(second);
      }),
    ]);

    assert.deepEqual(firstCapture.dependencies, [
      { file, hash: hash("first") },
    ]);

    assert.deepEqual(secondCapture.dependencies, [
      { file: second, hash: hash("second") },
    ]);

    const outer = await withSourceDependencies(async () => {
      sourceText(file);

      return withSourceDependencies(() => sourceText(second));
    });

    assert.deepEqual(outer.value.dependencies, secondCapture.dependencies);

    assert.deepEqual(outer.dependencies, [
      ...firstCapture.dependencies,
      ...secondCapture.dependencies,
    ]);
  }));

it("preserves failures and releases their dependency capture", async () => {
  const failure = new Error("capture failed");

  await assert.rejects(
    withSourceDependencies(() => {
      throw failure;
    }),
    (error) => error === failure,
  );

  assert.deepEqual(await withSourceDependencies(() => "next"), {
    value: "next",
    dependencies: [],
  });
});
