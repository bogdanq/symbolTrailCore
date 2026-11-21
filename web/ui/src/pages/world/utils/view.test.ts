import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FileSlice } from "@/api/files/types";
import type { RepoSlice } from "@/api/repos/types";
import { cycleView, repoCycleView } from "./view.ts";

function fileSlice(repo: string, id: string, out: FileSlice["out"]): FileSlice {
  return {
    id,
    absPath: "",
    out,
    in: [],
    exports: {},
    repo,
    size: null,
  };
}

function repoSlice(
  name: string,
  out: NonNullable<RepoSlice["out"]>,
): RepoSlice {
  return {
    name,
    root: `/${name}`,
    at: "",
    headSha: null,
    files: 0,
    bytes: 0,
    shaCount: 0,
    out,
  };
}

describe("repoCycleView", () => {
  it("keeps the snapshot cycle and drops the sink", () => {
    const view = repoCycleView([
      repoSlice("nodejs", []),
      repoSlice("cpa-front", [
        { to: "nodejs", kind: "import", n: 1 },
        { to: "mobile", kind: "import", n: 1 },
      ]),
      repoSlice("mobile", [
        { to: "nodejs", kind: "import", n: 1 },
        { to: "cpa-front", kind: "import", n: 1 },
      ]),
    ]);

    const ids = new Set(view.nodes.map((node) => node.id));

    assert.equal(view.edges.length, 2);

    assert.equal(
      view.edges.every((edge) => edge.cycle === true),
      true,
    );

    assert.equal(ids.has("cpa-front"), true);
    assert.equal(ids.has("mobile"), true);
    assert.equal(ids.has("nodejs"), false);
    assert.equal(view.cycles, 1);
  });
});

describe("cycleView", () => {
  it("closes a cross-repo file cycle and drops the one-way edge", () => {
    const files = [
      fileSlice(
        "cpa",
        "App.tsx",
        [{ to: "no-info.tsx", kind: "import", specifiers: [], repo: "mobile" }],
      ),
      fileSlice(
        "mobile",
        "no-info.tsx",
        [{ to: "App.tsx", kind: "import", specifiers: [], repo: "cpa" }],
      ),
      fileSlice(
        "cpa",
        "lonely.tsx",
        [{ to: "App.tsx", kind: "import", specifiers: [] }],
      ),
    ];

    const view = cycleView(files, false);
    const ids = new Set(view.nodes.map((node) => node.id));

    assert.equal(view.edges.length, 2);

    assert.equal(
      view.edges.every((edge) => edge.cycle === true),
      true,
    );

    assert.equal(ids.has("cpa:App.tsx"), true);
    assert.equal(ids.has("mobile:no-info.tsx"), true);
    assert.equal(ids.has("cpa:lonely.tsx"), false);

    assert.equal(
      view.nodes.find((node) => node.id === "cpa:App.tsx")?.label,
      "App.tsx",
    );
  });

  it("drops cycles that touch only test files when they are hidden", () => {
    const files = [
      {
        ...fileSlice(
          "cpa",
          "a.spec.tsx",
          [{ to: "b.spec.tsx", kind: "import", specifiers: [] }],
        ),
        tag: "test" as const,
      },
      {
        ...fileSlice(
          "cpa",
          "b.spec.tsx",
          [{ to: "a.spec.tsx", kind: "import", specifiers: [] }],
        ),
        tag: "test" as const,
      },
    ];

    assert.equal(cycleView(files, true).nodes.length, 0);
    assert.equal(cycleView(files, false).edges.length, 2);
  });
});
