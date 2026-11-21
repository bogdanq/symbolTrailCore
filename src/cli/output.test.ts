import assert from "node:assert/strict";
import { it } from "node:test";
import { setImmediate } from "node:timers/promises";
import {
  logOutput,
  withOutputSink,
  writeOutput,
  type OutputChunk,
} from "./output.ts";

it("isolates asynchronous pipeline output without replacing process streams", async () => {
  const stdout = process.stdout.write;
  const stderr = process.stderr.write;
  const first: OutputChunk[] = [];
  const second: OutputChunk[] = [];

  await Promise.all([
    withOutputSink(
      (chunk) => first.push(chunk),
      async () => {
        logOutput("first %d", 1);
        await setImmediate();
        writeOutput("stderr", "first progress");
      },
    ),
    withOutputSink(
      (chunk) => second.push(chunk),
      async () => {
        await setImmediate();
        logOutput("second %d", 2);
        writeOutput("stderr", "second progress");
      },
    ),
  ]);

  assert.deepEqual(first, [
    { stream: "stdout", text: "first 1\n" },
    { stream: "stderr", text: "first progress" },
  ]);

  assert.deepEqual(second, [
    { stream: "stdout", text: "second 2\n" },
    { stream: "stderr", text: "second progress" },
  ]);

  assert.equal(process.stdout.write, stdout);
  assert.equal(process.stderr.write, stderr);
});
