/** Синтетический исходник и его индекс для одинаковых сценариев профилирования. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { extractFacts } from "../../src/code-index/lang/index.ts";
import { graphFromMaps } from "../../src/mcp-graph/load.ts";
import type { GraphData } from "../../src/mcp-graph/types.ts";
import {
  openIndex,
  readFileSkeleton,
  readPublication,
  writeRepo,
  type IndexDb,
} from "../../src/sqlite/store.ts";
import type { ProfileCase } from "./config.ts";

export const PROFILE_FILE = "a.js";
const REPO = "profile";

export function sourceCode(spec: ProfileCase): string {
  const target = spec.sizeKiB * 1024;

  if (!Number.isSafeInteger(target) || target < 1024)
    throw new Error("sizeKiB must describe at least 1 KiB of source");

  if (spec.shape === "long-line") {
    const prefix = 'export function foo() {\n  return "';
    const suffix = '";\n}';

    return prefix + "x".repeat(target - prefix.length - suffix.length) + suffix;
  }

  const prefix = "export function foo() {\n  let value = 0;\n";
  const suffix = "  return value;\n}";
  const statement = `  value += 1; // ${"x".repeat(80)}\n`;
  const paddingPrefix = "  // ";
  const paddingSuffix = "\n";
  const available = target - prefix.length - suffix.length;

  const count = Math.floor(
    (available - paddingPrefix.length - paddingSuffix.length) /
      statement.length,
  );

  const padding =
    available -
    count * statement.length -
    paddingPrefix.length -
    paddingSuffix.length;

  return (
    prefix +
    statement.repeat(count) +
    paddingPrefix +
    "x".repeat(padding) +
    paddingSuffix +
    suffix
  );
}

export function sourceBlock(code: string): string {
  const lines = code.split("\n");

  return [
    `source ${PROFILE_FILE}:1-${lines.length}`,
    ...lines.map((line, index) => `${index + 1}  ${line}`),
  ].join("\n");
}

export function publicSource(code: string): {
  source: GraphData;
  close(): void;
} {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "card-profile-"));
  let db: IndexDb | undefined;

  try {
    const absolute = path.join(root, PROFILE_FILE);

    fs.writeFileSync(absolute, code);

    const facts = extractFacts(code, PROFILE_FILE).facts;

    const fileMap = {
      [PROFILE_FILE]: {
        id: PROFILE_FILE,
        absPath: absolute,
        in: [],
        out: [],
        exports: { foo: { file: PROFILE_FILE, line: 1 } },
      },
    };

    db = openIndex(path.join(root, "index.sqlite"));

    writeRepo(
      db,
      REPO,
      {
        fileMap,
        factsMap: { [PROFILE_FILE]: { facts } },
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
      },
      { root, at: "profile-fixture" },
    );

    const source = graphFromMaps(
      readFileSkeleton(db, REPO),
      {},
      { root, version: readPublication(db) },
    );

    source.sql = { db, repo: REPO };

    return {
      source,
      close() {
        db?.close();
        fs.rmSync(root, { recursive: true, force: true });
      },
    };
  }

  catch (error) {
    db?.close();
    fs.rmSync(root, { recursive: true, force: true });

    throw error;
  }
}
