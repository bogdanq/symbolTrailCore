import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  indexDbRelative,
  openIndexRead,
  readParsedFiles,
  readRepo,
} from "../../../sqlite/store.ts";
import { runIndex } from "./index.ts";
import { stagedRootFixture } from "./publication-stage-fixture.ts";

it("сохраняет сырые факты, scopes и библиотечные карточки после staging нескольких корней", async () => {
  const { root, source, second } = stagedRootFixture();

  try {
    await runIndex(
      [
        { name: "app", path: source },
        { name: "second", path: second },
      ],
      "staged",
      {
        cwd: root,
        blame: false,
        rebuild: true,
        writeCatalog: false,
        vectors: false,
      },
    );

    const db = openIndexRead(path.join(root, indexDbRelative("staged")));

    try {
      const saved = readRepo(db, "app")!;
      const parsed = readParsedFiles(db, "app");

      const call = saved.factsMap["entry.ts"]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "value",
      );

      assert.equal(call?.origin?.file, "value.ts");

      assert.ok(
        saved.chunkMap.chunks.some((chunk) =>
          chunk.text.includes("return value(argument)"),
        ),
      );

      assert.ok(
        parsed
          .get("entry.ts")
          ?.scopes?.bindings.some((binding) => binding.name === "argument"),
      );

      assert.equal(
        parsed
          .get("entry.ts")
          ?.facts.find((fact) => fact.role === "call" && fact.name === "value")
          ?.origin,
        undefined,
      );

      assert.ok(saved.libs?.some((card) => card.name === "foreign"));

      const foreign = saved.factsMap["value.ts"]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "foreign",
      );

      assert.equal(saved.libs?.[foreign!.lib!.i!]?.name, "foreign");
    }

    finally {
      db.close();
    }
  }

  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("публикует единственный корень без сериализации в staging", async (test) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "publication-single-"));
  const source = path.join(root, "source");
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, "entry.js"), "export const entry = 1;\n");
  let staged = 0;
  const write = fs.writeFileSync;

  test.mock.method(
    fs,
    "writeFileSync",
    (...args: Parameters<typeof fs.writeFileSync>) => {
      if (
        typeof args[0] === "string" &&
        args[0].includes("symboltrail-publication-")
      )
        staged += 1;

      return write(...args);
    },
  );

  try {
    await runIndex(
      [{ name: "app", path: source }],
      "single",
      {
        cwd: root,
        blame: false,
        rebuild: true,
        writeCatalog: false,
        vectors: false,
      },
    );

    assert.equal(staged, 0);
    const db = openIndexRead(path.join(root, indexDbRelative("single")));

    try {
      assert.ok(readParsedFiles(db, "app").get("entry.js")!.facts.length > 0);
    }

    finally {
      db.close();
    }
  }

  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("удаляет staging файлы нескольких корней при отказе публикации", async (test) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "publication-staged-cancel-"),
  );

  const source = path.join(root, "source");
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, "entry.js"), "export const entry = 1;\n");
  const second = path.join(root, "second");
  fs.mkdirSync(second);
  fs.writeFileSync(path.join(second, "entry.js"), "export const second = 2;\n");
  const staged: string[] = [];
  const write = fs.writeFileSync;

  test.mock.method(
    fs,
    "writeFileSync",
    (...args: Parameters<typeof fs.writeFileSync>) => {
      if (
        typeof args[0] === "string" &&
        args[0].includes("symboltrail-publication-")
      )
        staged.push(args[0]);

      return write(...args);
    },
  );

  try {
    await assert.rejects(
      runIndex(
        [
          { name: "app", path: source },
          { name: "second", path: second },
        ],
        "staged",
        {
          cwd: root,
          blame: false,
          rebuild: true,
          writeCatalog: false,
          vectors: false,
          beforePublish: async () => {
            assert.equal(staged.length, 2);
            assert.ok(staged.every((file) => fs.existsSync(file)));

            throw new Error("отмена перед публикацией");
          },
        },
      ),
      /отмена перед публикацией/,
    );

    assert.ok(staged.every((file) => !fs.existsSync(file)));
    const db = openIndexRead(path.join(root, indexDbRelative("staged")));

    try {
      assert.equal(readRepo(db, "app"), undefined);
    }

    finally {
      db.close();
    }
  }

  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
