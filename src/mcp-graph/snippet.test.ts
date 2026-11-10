import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import { sourceText, withSourceRead } from "./snippet";

async function withFile(run: (file: string) => void | Promise<void>): Promise<void> {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "source-read-"));
  const file = path.join(directory, "input.txt");

  try {
    await run(file);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
}

it("keeps synchronous reads in one frame and releases it afterwards", () =>
  withFile((file) => {
    fs.writeFileSync(file, "first");
    const value = withSourceRead(() => {
      assert.equal(sourceText(file), "first");
      fs.writeFileSync(file, "second");

      return sourceText(file);
    });

    assert.equal(value, "first");
    assert.equal(sourceText(file), "second");
  }));

it("retains the read frame across await", () =>
  withFile(async (file) => {
    fs.writeFileSync(file, "first");
    const value = await withSourceRead(async () => {
      await Promise.resolve();
      assert.equal(sourceText(file), "first");
      fs.writeFileSync(file, "second");
      await Promise.resolve();

      return sourceText(file);
    });

    assert.equal(value, "first");
    assert.equal(sourceText(file), "second");
  }));

it("isolates overlapping asynchronous reads of the same file", () =>
  withFile(async (file) => {
    let releaseFirst!: () => void;
    let releaseSecond!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    fs.writeFileSync(file, "first");
    const first = withSourceRead(async () => {
      assert.equal(sourceText(file), "first");
      await firstGate;

      return sourceText(file);
    });
    fs.writeFileSync(file, "second");
    const second = withSourceRead(async () => {
      assert.equal(sourceText(file), "second");
      await secondGate;

      return sourceText(file);
    });
    fs.writeFileSync(file, "outside");
    releaseFirst();
    assert.equal(await first, "first");
    releaseSecond();
    assert.equal(await second, "second");
    assert.equal(sourceText(file), "outside");
  }));

it("restores the enclosing frame after a nested read", () =>
  withFile((file) => {
    fs.writeFileSync(file, "outer");
    withSourceRead(() => {
      assert.equal(sourceText(file), "outer");
      fs.writeFileSync(file, "inner");
      assert.equal(
        withSourceRead(() => sourceText(file)),
        "inner",
      );
      assert.equal(sourceText(file), "outer");
    });
    assert.equal(sourceText(file), "inner");
  }));

it("preserves throw/rejection identity without leaking the frame", () =>
  withFile(async (file) => {
    const failure = new Error("read failed");
    fs.writeFileSync(file, "first");
    assert.throws(
      () =>
        withSourceRead(() => {
          sourceText(file);
          throw failure;
        }),
      (error) => error === failure,
    );
    await assert.rejects(
      withSourceRead(async () => {
        sourceText(file);
        await Promise.resolve();
        throw failure;
      }),
      (error) => error === failure,
    );
    fs.writeFileSync(file, "outside");
    assert.equal(sourceText(file), "outside");
  }));

it("does not cache a missing file", () =>
  withFile((file) => {
    withSourceRead(() => {
      assert.equal(sourceText(file), undefined);
      fs.writeFileSync(file, "created");
      assert.equal(sourceText(file), "created");
    });
  }));
