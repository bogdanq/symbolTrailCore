/** buildIssueMap: ключи из message, без каталога из воздуха. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildIssueMap } from "./build-issues.ts";
import type { GitCommit, IssueTemplate } from "./git-types.ts";

const template: IssueTemplate = { re: "\\b(GRAPH-\\d+)\\b", url: "mock://issues/{id}" };

function commit(message: string, at = "2024-01-01T00:00:00Z"): GitCommit {
  return { author: "t", at, message };
}

describe("buildIssueMap", () => {
  it("GRAPH-12 and GRAPH-7 on one sha; no mock catalog", () => {
    const map = buildIssueMap({ abc: commit("GRAPH-12 and GRAPH-7\nbody") }, template);
    assert.deepEqual(map.commit_issue.abc, ["GRAPH-12", "GRAPH-7"]);
    assert.equal(map.issues["GRAPH-12"]?.title, "GRAPH-12 and GRAPH-7");
    assert.equal(map.issues["GRAPH-7"]?.title, "GRAPH-12 and GRAPH-7");
    assert.equal(map.issues["GRAPH-12"]?.status, "");
    assert.equal(map.issues["GRAPH-12"]?.url, "mock://issues/GRAPH-12");
    assert.equal(map.issues["GRAPH-7"]?.url, "mock://issues/GRAPH-7");
    assert.equal(map.issues["GRAPH-20"], undefined);
  });

  it("title is the first line of the earliest message", () => {
    const map = buildIssueMap(
      {
        late: commit("later GRAPH-12", "2024-02-01T00:00:00Z"),
        early: commit("earlier GRAPH-12", "2024-01-01T00:00:00Z"),
      },
      template,
    );
    assert.equal(map.issues["GRAPH-12"]?.title, "earlier GRAPH-12");
    assert.deepEqual(map.commit_issue.early, ["GRAPH-12"]);
    assert.deepEqual(map.commit_issue.late, ["GRAPH-12"]);
  });

  it("no key in the message means no link", () => {
    const map = buildIssueMap({ abc: commit("no ticket") }, template);
    assert.deepEqual(map.commit_issue, {});
    assert.deepEqual(map.issues, {});
  });

  it("no template means an empty map", () => {
    const map = buildIssueMap({ abc: commit("GRAPH-12") });
    assert.deepEqual(map, { issues: {}, commit_issue: {} });
  });

  it("a broken re fails the build", () => {
    assert.throws(() =>
      buildIssueMap({ abc: commit("x") }, { re: "(", url: "mock://{id}" }),
    );
  });
});
