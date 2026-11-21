import { sourceRanges } from "../../../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { it } from "node:test";
import { collectDelivery } from "../../../context-delivery-fixture.ts";
import { indexFromMaps } from "../../../load.ts";
import { graphFromSources } from "../../../prepared-delivery/fixture.ts";
import { withFiles } from "../fixture.ts";
import { commit } from "./tests/fixture.ts";

it("groups review usages, bindings and source under one repository heading", () => {
  const own = {
    "target.js": "function target() { return 1; }\n",
    "uses.js": "function ownConsumer() { target(); }\n",
  };

  const foreign = {
    "uses.js": "function foreignConsumer() { remote(); }\n",
    "binding.js": "const remote = target;\n",
  };

  const files = Object.fromEntries([
    ...Object.entries(own).map(([file, code]) => [`app/${file}`, code]),
    ...Object.entries(foreign).map(([file, code]) => [`dep/${file}`, code]),
  ]);

  return withFiles(files, async (root, absolute) => {
    commit(root);
    const app = graphFromSources(`${root}/app`, own);
    const dep = graphFromSources(`${root}/dep`, foreign);

    const remote = dep.factsMap["uses.js"]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "remote",
    )!;

    remote.origin = {
      file: "target.js",
      symbol: "target.js///target/function",
      repo: "app",
    };

    remote.binding = {
      file: "binding.js",
      symbol: "binding.js///remote/variable",
      repo: "dep",
    };

    const graph = indexFromMaps(
      [
        { ...app, repo: "app" },
        { ...dep, repo: "dep" },
      ],
      { root },
    );

    writeFileSync(
      absolute["app/target.js"]!,
      own["target.js"].replace("1;", "2;"),
    );

    const raw = execFileSync(
      "git",
      ["diff", "HEAD", "--", "app/target.js"],
      { cwd: root, encoding: "utf8" },
    ).trimEnd();

    const text = await collectDelivery(
      graph,
      "review",
      { queries: [{ repo: "app", files: ["target.js"] }] },
    );

    assert.ok(text.startsWith(raw), text);

    assert.equal(
      (text.match(/^repo app$/gm) ?? []).length,
      1,
      text,
    );

    assert.equal(
      (text.match(/^repo dep$/gm) ?? []).length,
      1,
      text,
    );

    assert.doesNotMatch(text, /^source |source .*\brepo\b/m);

    const ownSection = text.slice(
      text.indexOf("\nrepo app\n") + "\nrepo app\n".length,
      text.indexOf("\nrepo dep\n"),
    );

    const foreignSection = text.slice(
      text.indexOf("\nrepo dep\n") + "\nrepo dep\n".length,
    );

    assert.deepEqual(sourceRanges(ownSection, "uses.js"), [
      "source uses.js:1-1",
    ]);

    assert.match(ownSection, /^1 function ownConsumer\(\)/m);
    assert.match(ownSection, /^ target\s+target\.js:1:.* \[target 1\]$/m);
    assert.match(foreignSection, /^ uses target 1$/m);
    assert.doesNotMatch(foreignSection, /\brepo app\b/);
    assert.match(foreignSection, /^ binding remote binding\.js:1:/m);

    assert.deepEqual(sourceRanges(foreignSection, "uses.js"), [
      "source uses.js:1-1",
    ]);

    assert.match(foreignSection, /^1 function foreignConsumer\(\)/m);

    assert.ok(
      foreignSection
        .split("\n")
        .every(
          (line) =>
            !line ||
            line.startsWith(" ") ||
            line.startsWith("[SOURCE] ") ||
            /^\d+ /.test(line),
        ),
    );
  });
});

it("review references identical cross-repository targets without repeating their owners", () => {
  const target = { "target.js": "function foo() { return 1; }\n" };
  const consumer = { "uses.js": "foo();\nfoo();\n" };

  const files = Object.fromEntries([
    ...["alpha", "beta"].flatMap((repo) =>
      Object.entries(target).map(([file, code]) => [`${repo}/${file}`, code]),
    ),
    ...Object.entries(consumer).map(([file, code]) => [`gamma/${file}`, code]),
  ]);

  return withFiles(files, async (root, absolute) => {
    commit(root);

    const owners = ["alpha", "beta"].map((repo) => ({
      ...graphFromSources(`${root}/${repo}`, target),
      repo,
    }));

    const gamma = graphFromSources(`${root}/gamma`, consumer);

    for (const fact of gamma.factsMap["uses.js"]!.facts) {
      if (fact.role !== "call") continue;

      fact.origin = {
        file: "target.js",
        symbol: "target.js///foo/function",
        repo: fact.line === 1 ? "alpha" : "beta",
      };
    }

    const graph = indexFromMaps([...owners, { ...gamma, repo: "gamma" }], {
      root,
    });

    for (const repo of ["alpha", "beta"]) {
      writeFileSync(
        absolute[`${repo}/target.js`]!,
        target["target.js"].replace("1;", "2;"),
      );
    }

    const text = await collectDelivery(
      graph,
      "review",
      {
        queries: [
          {
            files: [absolute["alpha/target.js"]!, absolute["beta/target.js"]!],
          },
        ],
      },
    );

    const sections = new Map<string, string[]>();
    let current: string[] | undefined;

    for (const line of text.split("\n")) {
      if (["repo alpha", "repo beta", "repo gamma"].includes(line)) {
        const repo = line.slice(5);
        assert.ok(!sections.has(repo), text);
        current = [];
        sections.set(repo, current);
      }

      else current?.push(line);
    }

    assert.equal(
      sections.size,
      3,
      text,
    );

    for (const [index, repo] of ["alpha", "beta"].entries()) {
      const section = sections.get(repo)!.join("\n");

      assert.match(
        section,
        new RegExp(`^ foo target\\.js:1:.* \\[target ${index + 1}\\]$`, "m"),
      );

      assert.doesNotMatch(section, /uses target|uses\.js/);
    }

    const uses = sections.get("gamma")!.join("\n");

    assert.match(uses, /^ uses target 1\n  uses\.js:1:1 call foo @0-5$/m);
    assert.match(uses, /^ uses target 2\n  uses\.js:2:1 call foo @7-12$/m);
    assert.doesNotMatch(uses, /foo target\.js|\brepo (?:alpha|beta)\b/);
  });
});
