/** Пайплайн: file-map → facts → git-map / issue-map. Свой git в tmp. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "child_process";
import * as fs from "fs";
import os from "os";
import path from "path";
import { buildFileGraph } from "../file-graph/build.ts";
import { buildFactsMap } from "../fact-graph/builder/build.ts";
import { buildGitMap, finishGitMap, type GitIssueMaps } from "./build-git.ts";
import type { Fact } from "../fact-graph/model/types.ts";
import { withFixture } from "../../test/pipeline.ts";
import { createJavascriptPack } from "../lang/index.ts";
import { spanToLineRange } from "./span-lines.ts";

const B_JS_V2 = [
  "// комментарий 😀",
  "export function foo() {",
  "  // кириллица",
  "  if (!x) return;",
  "}",
  "function bar() {}",
  "export class C {",
  "  meth() {",
  "    return 1;",
  "  }",
  "}",
  "",
].join("\n");

const A_JS = 'import { foo } from "./b.js";\nfoo();\n';

function git(cwd: string, args: string[]): string {
  return execFileSync(
    "git",
    args,
    {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    },
  );
}

async function withGitIndex(
  run: (ctx: {
    root: string;
    sha1: string;
    sha2: string;
    fileMap: ReturnType<typeof buildFileGraph>["fileMap"];
    factsMap: ReturnType<typeof buildFactsMap>;
    gitMap: GitIssueMaps["gitMap"];
    issueMap: GitIssueMaps["issueMap"];
  }) => void | Promise<void>,
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "git-map-"));

  try {
    git(root, ["init"]);
    git(root, ["config", "user.email", "t@t"]);
    git(root, ["config", "user.name", "t"]);
    git(root, ["config", "commit.gpgsign", "false"]);

    fs.writeFileSync(path.join(root, "b.js"), "export function foo() {}\n");
    git(root, ["add", "b.js"]);
    git(root, ["commit", "-m", "export foo GRAPH-7"]);
    const sha1 = git(root, ["rev-parse", "HEAD"]).trim();

    fs.writeFileSync(path.join(root, "a.js"), A_JS);
    fs.writeFileSync(path.join(root, "b.js"), B_JS_V2);
    git(root, ["add", "a.js", "b.js"]);
    git(root, ["commit", "-m", "foo: reject empty GRAPH-12"]);
    const sha2 = git(root, ["rev-parse", "HEAD"]).trim();

    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);

    const { gitMap, issueMap } = await buildGitMap({
      fileMap,
      factsMap,
      gitCwd: root,
      issue: { re: "\\b(GRAPH-\\d+)\\b", url: "mock://issues/{id}" },
    });

    await run({ root, sha1, sha2, fileMap, factsMap, gitMap, issueMap });
  }

  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function declOf(
  factsMap: ReturnType<typeof buildFactsMap>,
  file: string,
  name: string,
  declKind: string,
) {
  return factsMap[file]?.facts.find(
    (f) => f.role === "decl" && f.name === name && f.declKind === declKind,
  );
}

function coversLine(
  ranges: { start: number; end: number; sha: string }[] | undefined,
  line: number,
): string | undefined {
  return ranges?.find((r) => r.start <= line && line <= r.end)?.sha;
}

describe("buildGitMap", () => {
  it("keeps the narrowest declaration and point order across overlapping spans and blame ranges", () => {
    const source = `// я😀\n${"x\n".repeat(400)}`;
    const facts: Fact[] = [];
    let seed = 17;

    const next = () => {
      seed = (seed * 16807) % 2147483647;

      return seed;
    };

    for (let index = 0; index < 160; index++) {
      const start = next() % source.length;
      const end = Math.min(source.length, start + (next() % 180));

      facts.push({
        role: "decl",
        declKind: "function",
        name: `foo${index}`,
        symbol: `a.js///foo${index}/function`,
        line: 1,
        span_start: start,
        span_end: end,
      });
    }

    // Полностью совпавшие интервалы сохраняют приоритет первого объявления.
    facts.push({ ...facts[0]!, name: "duplicate", symbol: "duplicate" });

    const ranges = [
      { start: 350, end: 401, sha: "first" },
      { start: 1, end: 150, sha: "second" },
      { start: 151, end: 350, sha: "first" },
      { start: 20, end: 50, sha: "missing" },
    ];

    const declarations = facts.map((fact) => ({
      fact,
      ...spanToLineRange(
        source,
        fact.span_start!,
        fact.span_end!,
      ),
    }));

    const expected: GitIssueMaps["gitMap"]["sha_points"] = {};
    const seen = new Set<string>();

    for (const range of ranges) {
      if (range.sha === "missing") continue;

      for (let line = range.start; line <= range.end; line++) {
        const covering = declarations.filter(
          (item) => item.lineStart <= line && line <= item.lineEnd,
        );

        if (!covering.length) continue;

        const pick = covering.reduce((a, b) => {
          const width = (item: typeof a) => item.lineEnd - item.lineStart;

          const span = (item: typeof a) =>
            item.fact.span_end! - item.fact.span_start!;

          if (width(a) !== width(b)) return width(a) < width(b) ? a : b;

          if (span(a) !== span(b)) return span(a) < span(b) ? a : b;

          return a.fact.span_start! >= b.fact.span_start! ? a : b;
        });

        const key = `${range.sha}\0${pick.fact.symbol}`;

        if (seen.has(key)) continue;

        seen.add(key);

        (expected[range.sha] ??= []).push({
          file: "a.js",
          symbol: pick.fact.symbol,
        });
      }
    }

    withFixture({ "a.js": source }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const { gitMap } = finishGitMap(
        fileMap,
        { "a.js": { facts } },
        {
          blame: { "a.js": ranges },
          blameIds: ["a.js"],
          commits: {
            first: { author: "a", at: "", message: "" },
            second: { author: "b", at: "", message: "" },
          },
        },
      );

      assert.deepEqual(gitMap.sha_points, expected);
      assert.equal(Object.keys(gitMap.decl_lines).length, facts.length);
    });
  });

  it("blame on a.js is merged ranges; foo body lines have GRAPH-12 sha", async () => {
    await withGitIndex(({ sha2, gitMap }) => {
      const ranges = gitMap.blame["a.js"];
      assert.ok(ranges && ranges.length >= 1, "blame a.js");

      assert.equal(
        ranges.length,
        1,
        "adjacent same sha merged, not a hole per line",
      );

      assert.equal(ranges[0].start, 1);
      assert.equal(ranges[0].end, 2);
      assert.equal(ranges[0].sha, sha2);
      assert.match(ranges[0].sha, /^[0-9a-f]{40}$/);

      const fooLines = Object.values(gitMap.decl_lines).find(
        (d) => d.file === "b.js" && d.symbol.endsWith("/foo/function"),
      );

      assert.ok(fooLines, "decl_lines foo in b.js");
      let bodySha: string | undefined;

      for (let line = fooLines.line_start; line <= fooLines.line_end; line++) {
        const sha = coversLine(gitMap.blame["b.js"], line);

        if (sha === sha2) bodySha = sha;
      }

      assert.equal(bodySha, sha2);
    });
  });

  it("decl_lines of foo are 1-based lines; Cyrillic/emoji before foo do not shift onto bar", async () => {
    await withGitIndex(({ root, factsMap, gitMap }) => {
      const code = fs.readFileSync(path.join(root, "b.js"), "utf-8");

      const foo = declOf(
        factsMap,
        "b.js",
        "foo",
        "function",
      );

      const bar = declOf(
        factsMap,
        "b.js",
        "bar",
        "function",
      );

      assert.ok(foo && bar && foo.span_start != null && foo.span_end != null);

      const jsIndex = code.indexOf("function foo");

      const utf8Index = Buffer.from(code, "utf-8").indexOf(
        Buffer.from("function foo"),
      );

      assert.equal(foo.span_start, jsIndex);
      assert.notEqual(foo.span_start, utf8Index);

      assert.ok(
        utf8Index > jsIndex,
        "Cyrillic/emoji shift UTF-8 bytes vs JS index",
      );

      const lines = gitMap.decl_lines[foo.symbol];
      assert.ok(lines);
      assert.equal(lines.file, "b.js");
      assert.equal(lines.symbol, foo.symbol);
      assert.equal(lines.line_start, 2);
      assert.equal(lines.line_end, 5);
      assert.ok(lines.line_start < 20, "lines, not byte offsets");

      const barLines = gitMap.decl_lines[bar.symbol];
      assert.ok(barLines);
      assert.equal(barLines.line_start, 6);
      assert.notEqual(lines.line_start, barLines.line_start);

      const fromSpan = spanToLineRange(
        code,
        foo.span_start,
        foo.span_end,
      );

      assert.equal(fromSpan.lineStart, 2);
      assert.equal(fromSpan.lineEnd, 5);
    });
  });

  it("sha_points of GRAPH-12 sha has foo with facts.symbol, not name", async () => {
    await withGitIndex(({ sha2, factsMap, gitMap }) => {
      const foo = declOf(
        factsMap,
        "b.js",
        "foo",
        "function",
      );

      assert.ok(foo);
      const points = gitMap.sha_points[sha2] ?? [];

      const hit = points.find((p) => p.symbol === foo.symbol);

      assert.ok(hit, "sha_points includes foo decl");
      assert.equal(hit.file, "b.js");
      assert.equal(hit.symbol, foo.symbol);
      assert.notEqual(hit.symbol, "foo");
      assert.ok(hit.symbol.includes("/foo/function"));
      assert.match(sha2, /^[0-9a-f]{40}$/);
      assert.equal(gitMap.commits[sha2]?.message.includes("GRAPH-12"), true);
    });
  });

  it("sha_points on meth body is method symbol, not class C", async () => {
    await withGitIndex(({ sha2, factsMap, gitMap }) => {
      const meth = declOf(
        factsMap,
        "b.js",
        "meth",
        "method",
      );

      const cls = declOf(
        factsMap,
        "b.js",
        "C",
        "class",
      );

      assert.ok(meth && cls);
      const methLines = gitMap.decl_lines[meth.symbol];
      assert.ok(methLines);
      assert.ok(methLines.line_start >= 8);
      const points = gitMap.sha_points[sha2] ?? [];

      assert.ok(
        points.some((p) => p.symbol === meth.symbol),
        "narrow meth is in sha_points",
      );

      const innerLine = methLines.line_start + 1;

      const covering = Object.values(gitMap.decl_lines).filter(
        (d) =>
          d.file === "b.js" &&
          d.line_start <= innerLine &&
          innerLine <= d.line_end,
      );

      const widths = covering.map((d) => ({
        symbol: d.symbol,
        w: d.line_end - d.line_start,
      }));

      const narrow = widths.reduce((a, b) => (a.w <= b.w ? a : b));

      assert.equal(narrow.symbol, meth.symbol);
      assert.notEqual(narrow.symbol, cls.symbol);
    });
  });

  it("commit_issue of second sha is GRAPH-12; issues GRAPH-12 title", async () => {
    await withGitIndex(({ sha2, gitMap, issueMap }) => {
      assert.deepEqual(issueMap.commit_issue[sha2], ["GRAPH-12"]);

      assert.equal(
        issueMap.issues["GRAPH-12"]?.title,
        "foo: reject empty GRAPH-12",
      );

      assert.equal(issueMap.issues["GRAPH-12"]?.status, "");
      assert.equal(issueMap.issues["GRAPH-12"]?.url, "mock://issues/GRAPH-12");
      assert.equal(issueMap.issues["GRAPH-7"], undefined);
      assert.equal(issueMap.issues["GRAPH-20"], undefined);
      assert.equal(gitMap.commits[sha2]?.message.includes("GRAPH-12"), true);
      assert.equal("null" in issueMap.commit_issue, false);
    });
  });

  it("file-map a.js → b.js import foo has no extra git fields", async () => {
    await withGitIndex(({ fileMap }) => {
      assert.deepEqual(fileMap["a.js"]?.out, [
        { to: "b.js", specifiers: ["foo"], kind: "import", line: 1 },
      ]);

      assert.deepEqual(fileMap["b.js"]?.in, [
        { from: "a.js", specifiers: ["foo"], kind: "import", line: 1 },
      ]);

      const node = fileMap["a.js"];
      assert.ok(node);
      assert.equal("authors" in node, false);

      assert.deepEqual(Object.keys(node).sort(), [
        "absPath",
        "exports",
        "id",
        "in",
        "out",
      ]);
    });
  });

  it("uncommitted blame lines do not become sha_points", async () => {
    await withGitIndex(async ({ root }) => {
      const file = path.join(root, "b.js");

      const text = fs
        .readFileSync(file, "utf8")
        .replace("if (!x) return;", "if (!x) return 2;");

      fs.writeFileSync(file, text);
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const { gitMap } = await buildGitMap({ fileMap, factsMap, gitCwd: root });

      for (const sha of Object.keys(gitMap.sha_points)) {
        assert.ok(gitMap.commits[sha], sha);
      }

      assert.equal(gitMap.sha_points["0".repeat(40)], undefined);
    });
  });

  it("no git: empty commits/blame/sha_points; issues catalog without commit_issue", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "git-map-nogit-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.js"),
        'import { foo } from "./b.js";\nfoo();\n',
      );

      fs.writeFileSync(path.join(root, "b.js"), "export function foo() {}\n");
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const { gitMap, issueMap } = await buildGitMap({
        fileMap,
        factsMap,
        gitCwd: root,
      });

      assert.deepEqual(gitMap.commits, {});
      assert.deepEqual(gitMap.blame, {});
      assert.deepEqual(gitMap.sha_points, {});
      assert.deepEqual(gitMap.decl_lines, {});
      assert.deepEqual(issueMap.issues, {});
      assert.deepEqual(issueMap.commit_issue, {});
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
