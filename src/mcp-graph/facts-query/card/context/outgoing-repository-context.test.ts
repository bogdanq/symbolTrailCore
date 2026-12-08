import { sourceRanges } from "../../../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { collectDelivery } from "../../../context-delivery-fixture.ts";
import { indexFromMaps } from "../../../load.ts";
import { graphFromSources } from "../../../prepared-delivery/fixture.ts";
import { withFiles } from "../fixture.ts";

it("keeps exact remote targets and bindings with source for the selected declaration", () => {
  const own = {
    "host.js": "function host() {\n  remote();\n  local();\n}\n",
    "local.js": "function local() { return 'LOCAL'; }\n",
  };

  const foreign = {
    "target.js": "function remoteTarget() { return 'REMOTE'; }\n",
    "binding.js": "const remote = remoteTarget;\n",
  };

  const files = Object.fromEntries([
    ...Object.entries(own).map(([file, code]) => [`app/${file}`, code]),
    ...Object.entries(foreign).map(([file, code]) => [`dep/${file}`, code]),
  ]);

  return withFiles(files, async (root) => {
    const app = graphFromSources(`${root}/app`, own);
    const dep = graphFromSources(`${root}/dep`, foreign);

    const remote = app.factsMap["host.js"]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "remote",
    )!;

    remote.origin = {
      file: "target.js",
      symbol: "target.js///remoteTarget/function",
      repo: "dep",
    };

    remote.binding = {
      file: "binding.js",
      symbol: "binding.js///remote/variable",
      repo: "dep",
    };

    const local = app.factsMap["host.js"]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "local",
    )!;

    local.origin = { file: "local.js", symbol: "local.js///local/function" };

    const graph = indexFromMaps(
      [
        { ...app, repo: "app" },
        { ...dep, repo: "dep" },
      ],
      { root },
    );

    const text = await collectDelivery(
      graph,
      "context",
      {
        queries: [
          {
            repo: "app",
            file: "host.js",
            symbol: "host",
            direction: "outgoing",
          },
        ],
      },
    );

    assert.match(
      text,
      /^context host host\.js:1:10-4 repo app\nfunction host\(\)$/m,
    );

    assert.match(text, /^outgoing 2$/m);

    assert.match(
      text,
      /^    2:3 call remote · → remoteTarget target\.js:1:\d+ repo dep · binding remote binding\.js:1:\d+ repo dep$/m,
    );

    assert.doesNotMatch(text, /^repo dep$/m);

    assert.match(text, /^    3:3 call local · → local local\.js:1:\d+$/m);

    assert.deepEqual(sourceRanges(text, "host.js"), ["source host.js:1-4"]);
    assert.deepEqual(sourceRanges(text, "local.js"), []);
    assert.deepEqual(sourceRanges(text, "target.js"), []);
    assert.doesNotMatch(text, /^\[SOURCE\] binding\.js/m);
  });
});
