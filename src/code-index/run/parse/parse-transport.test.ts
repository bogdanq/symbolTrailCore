import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import Piscina, { transferableSymbol, valueSymbol } from "piscina";
import { withJobBudget } from "../jobs/pool.ts";
import { parseFilesInPool, parseFilesSync } from "./parse-pool.ts";
import type { WorkerJob, WorkerWireResult } from "./worker-protocol.ts";
import parseWorker from "./parse-worker.ts";
import { decodeParsedBody } from "../transport/parsed-body.ts";

it("передаёт архивы JS/TS из parser worker в буферах без лишней ёмкости", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "parse-transport-"));

  test.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const files = [
    { id: "entry.js", source: "export const value = 1;" },
    { id: "entry.ts", source: "export interface Value { value: number; }" },
    { id: "empty.ts", source: "" },
  ].map(({ id, source }) => {
    const absPath = path.join(directory, id);
    fs.writeFileSync(absPath, source);

    return { id, absPath };
  });

  type Pool = Piscina<WorkerJob, WorkerWireResult>;

  const original: Pool["run"] = Piscina.prototype.run;
  const archives: Uint8Array[] = [];

  test.mock.method(
    Piscina.prototype,
    "run",
    function (this: Pool, job: WorkerJob) {
      return original.call(this, job).then((wire: WorkerWireResult) => {
        if ("body" in wire) archives.push(wire.body);

        return wire;
      });
    },
  );

  const actual = await withJobBudget(2, () =>
    parseFilesInPool(
      files.map(({ id, absPath }) => ({ repo: "app", fileId: id, absPath })),
    ),
  );

  assert.deepEqual(actual.app, parseFilesSync(files));
  assert.equal(archives.length, files.length);

  for (const archive of archives) {
    assert.equal(archive.byteOffset, 0);
    assert.equal(archive.buffer.byteLength, archive.byteLength);
    assert.ok(archive.byteLength > 0);
  }
});

it("отсоединяет архив у parser worker при передаче владения", (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "parse-owned-body-"));

  test.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const absPath = path.join(directory, "entry.ts");
  fs.writeFileSync(absPath, "export const value = 1;");

  const movable = parseWorker({ repo: "app", fileId: "entry.ts", absPath });
  const wire: unknown = Reflect.get(movable, valueSymbol);
  const buffer: unknown = Reflect.get(movable, transferableSymbol);
  assert.ok(buffer instanceof ArrayBuffer);
  assert.ok(wire && typeof wire === "object" && "body" in wire);
  assert.ok(wire.body instanceof Uint8Array);

  const received = structuredClone(wire, { transfer: [buffer] });
  assert.equal(buffer.byteLength, 0);
  assert.equal(wire.body.byteLength, 0);
  assert.ok(received.body instanceof Uint8Array);

  assert.ok(
    decodeParsedBody(received.body).facts.some((fact) => fact.name === "value"),
  );
});
