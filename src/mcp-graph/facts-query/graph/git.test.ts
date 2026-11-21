import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { graphQuery } from "../index.ts";
import { graphFromMaps } from "../../load";
import {
  GIT_SHA,
  GIT_SHA_BODY,
  GIT_SHA_CLASS_HEAD,
  GIT_SHA_CLASS_TAIL,
  GIT_SHA_METH,
  file,
  sampleGit,
  sampleGitClassMeth,
  sampleGitSplit,
} from "../fixtures.ts";

describe("graph include git/issue", () => {
  it("graph include git fills git.sha from blame decl; sites have no git", () => {
    const env = graphQuery(sampleGit(), {
      file: "a.js",
      symbol: "foo",
      include: ["git"],
    });
    assert.equal(env.git?.sha, GIT_SHA);
    assert.equal(env.git?.author, "t");
    assert.equal(env.issue, undefined);
    assert.ok(env.sites.length > 0);
    assert.ok(env.sites.every((s) => !("git" in s) && !("sha" in s)));
  });

  it("graph include git and issue fills issue.id GRAPH-12", () => {
    const env = graphQuery(sampleGit(), {
      file: "a.js",
      symbol: "foo",
      include: ["git", "issue"],
    });
    assert.equal(env.git?.sha, GIT_SHA);
    assert.equal(env.issue?.id, "GRAPH-12");
    assert.equal(env.issue?.title, "foo rejects empty input");
  });

  it("include issue without git fills issue and omits git key", () => {
    const env = graphQuery(sampleGit(), {
      file: "a.js",
      symbol: "foo",
      include: ["issue"],
    });
    assert.equal(env.git, undefined);
    assert.equal(env.issue?.id, "GRAPH-12");
  });

  it("no commit_issue omits issue", () => {
    const env = graphQuery(sampleGit({ commitIssue: false }), {
      file: "a.js",
      symbol: "foo",
      include: ["git", "issue"],
    });
    assert.equal(env.issue, undefined);
    assert.equal(env.git?.sha, GIT_SHA);
  });

  it("file+symbol without line keeps git.sha of foo header", () => {
    const env = graphQuery(sampleGitSplit(), {
      file: "a.js",
      symbol: "foo",
      include: ["git"],
    });
    assert.equal(env.git?.sha, GIT_SHA);
  });

  it("file+symbol+line blames q.line body not of.line header", () => {
    const env = graphQuery(sampleGitSplit(), {
      file: "a.js",
      symbol: "foo",
      line: 3,
      include: ["git"],
    });
    assert.equal(env.git?.sha, GIT_SHA_BODY);
    assert.notEqual(env.git?.sha, GIT_SHA);
  });

  it("file+line stack blames cursor line and issue of body sha", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-git-line-"));
    try {
      const aPath = path.join(root, "a.js");
      const src = "export function foo() {\n  return 1;\n}\n";
      fs.writeFileSync(aPath, src);
      const split = sampleGitSplit();
      const g = graphFromMaps(
        {
          "a.js": file("a.js", {
            absPath: aPath,
            exports: { foo: { file: "a.js", line: 1 } },
          }),
        },
        {
          "a.js": {
            facts: [
              {
                role: "decl",
                name: "foo",
                symbol: "a.js///foo/function",
                line: 1,
                declKind: "function",
                span_start: 0,
                span_end: src.length,
              },
            ],
          },
        },
        { root },
        { gitMap: split.gitMap, issueMap: split.issueMap },
      );
      const env = graphQuery(g, {
        file: "a.js",
        line: 2,
        include: ["git", "issue"],
      });
      assert.equal(env.of?.name, "foo");
      assert.equal(env.git?.sha, GIT_SHA_BODY);
      assert.equal(env.issue?.id, "GRAPH-12");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("git.history is unique shas on foo span newest first; git.sha is 4a pick", () => {
    const header = graphQuery(sampleGitSplit(), {
      file: "a.js",
      symbol: "foo",
      include: ["git"],
    });
    assert.equal(header.git?.sha, GIT_SHA);
    assert.deepEqual(
      header.git?.history?.map((h) => h.sha),
      [GIT_SHA_BODY, GIT_SHA],
    );
    assert.ok(header.sites.every((s) => !("git" in s) && !("history" in s)));
    const body = graphQuery(sampleGitSplit(), {
      file: "a.js",
      symbol: "foo",
      line: 3,
      include: ["git"],
    });
    assert.equal(body.git?.sha, GIT_SHA_BODY);
    assert.deepEqual(
      body.git?.history?.map((h) => h.sha),
      [GIT_SHA_BODY, GIT_SHA],
    );
  });

  it("include git on dirty a.js sets git.stale working-tree; snapshot sha and history unchanged", () => {
    const env = graphQuery(sampleGit({ dirtyFiles: ["a.js"] }), {
      file: "a.js",
      symbol: "foo",
      include: ["git"],
    });
    assert.equal(env.git?.stale, "working-tree");
    assert.equal(env.git?.sha, GIT_SHA);
    assert.equal(env.git?.author, "t");
    assert.ok(env.sites.every((s) => !("stale" in s) && !("git" in s)));

    const split = sampleGitSplit();
    split.dirtyFiles = ["a.js"];
    const splitEnv = graphQuery(split, {
      file: "a.js",
      symbol: "foo",
      include: ["git"],
    });
    assert.equal(splitEnv.git?.stale, "working-tree");
    assert.equal(splitEnv.git?.sha, GIT_SHA);
    assert.deepEqual(
      splitEnv.git?.history?.map((h) => h.sha),
      [GIT_SHA_BODY, GIT_SHA],
    );

    const otherDirty = graphQuery(sampleGit({ dirtyFiles: ["b.js"] }), {
      file: "a.js",
      symbol: "foo",
      include: ["git"],
    });
    assert.equal(otherDirty.git?.sha, GIT_SHA);
    assert.equal(otherDirty.git?.stale, undefined);

    const clean = graphQuery(sampleGit(), {
      file: "a.js",
      symbol: "foo",
      include: ["git"],
    });
    assert.equal(clean.git?.sha, GIT_SHA);
    assert.equal(clean.git?.stale, undefined);
  });

  it("empty blame with decl_lines sets git.stale working-tree and does not invent sha", () => {
    const g = sampleGit();
    g.gitMap!.blame = {};
    g.gitMap!.commits = {};
    g.gitMap!.sha_points = {};
    const env = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      include: ["git", "issue"],
    });
    assert.equal(env.git?.stale, "working-tree");
    assert.equal(env.git?.sha, undefined);
    assert.equal(env.git?.author, undefined);
    assert.equal(env.issue, undefined);

    const noDecl = sampleGit();
    noDecl.gitMap!.blame = {};
    noDecl.gitMap!.decl_lines = {};
    const missing = graphQuery(noDecl, {
      file: "a.js",
      symbol: "foo",
      include: ["git"],
    });
    assert.equal(missing.git, undefined);
  });

  it("meth history is narrow decl not class C shell shas", () => {
    const g = sampleGitClassMeth();
    const meth = graphQuery(g, {
      file: "a.js",
      symbol: "meth",
      include: ["git"],
    });
    assert.deepEqual(
      meth.git?.history?.map((h) => h.sha),
      [GIT_SHA_METH],
    );
    assert.equal(meth.git?.sha, GIT_SHA_METH);
    const cls = graphQuery(g, {
      file: "a.js",
      symbol: "C",
      include: ["git"],
    });
    assert.deepEqual(
      cls.git?.history?.map((h) => h.sha),
      [GIT_SHA_CLASS_TAIL, GIT_SHA_METH, GIT_SHA_CLASS_HEAD],
    );
  });
});
