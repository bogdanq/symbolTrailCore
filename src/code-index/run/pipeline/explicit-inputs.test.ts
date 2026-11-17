import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { createIndexRequest } from "../service/client-request.ts";
import { runIndex } from "./index.ts";
import {
  indexDbRelative,
  openIndexRead,
  readParsedFiles,
} from "../../../sqlite/store.ts";
import type { WriteLifecycle } from "./write-lifecycle.ts";

it("библиотечный запрос и pipeline не читают argv, а lifecycle принадлежит вызывающему приложению", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "explicit-pipeline-"));
  const source = path.join(root, "source");
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, "entry.js"), "export const value = 1;");
  const descriptor = Object.getOwnPropertyDescriptor(process, "argv")!;
  const events: string[] = [];
  let writing = 0;
  let opened = 0;

  const writeLifecycle: WriteLifecycle = {
    opened() {
      opened += 1;
      events.push("open");
    },
    closed() {
      assert.equal(writing, 0);
      opened -= 1;
      events.push("close");
    },
    enterWrite() {
      writing += 1;
      events.push("write");
    },
    leaveWrite() {
      writing -= 1;
    },
  };

  try {
    Object.defineProperty(
      process,
      "argv",
      {
        configurable: true,
        get() {
          throw new Error("Библиотечный путь прочитал process.argv");
        },
      },
    );

    const request = createIndexRequest(
      [{ path: source }],
      "explicit",
      { cwd: root, writeLifecycle },
    );

    assert.equal(request.options.blame, false);
    assert.equal(request.options.vectors, false);
    assert.equal("writeLifecycle" in request.options, false);

    const enabled = createIndexRequest(
      [{ path: source }],
      "explicit",
      { cwd: root, blame: true, vectors: true },
    );

    assert.equal(enabled.options.blame, true);
    assert.equal(enabled.options.vectors, true);

    await runIndex(
      request.roots,
      request.world,
      {
        cwd: root,
        rebuild: true,
        writeCatalog: false,
        writeLifecycle,
      },
    );

    assert.equal(opened, 0);
    assert.equal(writing, 0);
    assert.ok(events.includes("write"));
    assert.equal(events.filter((event) => event === "open").length, 2);
    assert.equal(events.filter((event) => event === "close").length, 2);

    const failure = new Error("Отказ перед записью");

    writeLifecycle.checkpoint = () => {
      throw failure;
    };

    await assert.rejects(
      runIndex(
        request.roots,
        request.world,
        {
          cwd: root,
          rebuild: true,
          writeCatalog: false,
          writeLifecycle,
        },
      ),
      (error) => error === failure,
    );

    assert.equal(opened, 0);
    assert.equal(writing, 0);
    assert.equal(events.filter((event) => event === "open").length, 4);
    assert.equal(events.filter((event) => event === "close").length, 4);

    const db = openIndexRead(path.join(root, indexDbRelative("explicit")));

    try {
      assert.equal(readParsedFiles(db, path.basename(source)).size, 1);
    }

    finally {
      db.close();
    }
  }

  finally {
    Object.defineProperty(
      process,
      "argv",
      descriptor,
    );

    fs.rmSync(root, { recursive: true, force: true });
  }
});
