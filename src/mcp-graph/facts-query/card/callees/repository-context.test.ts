import { sourceRanges } from "../../../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { collectDelivery } from "../../../context-delivery-fixture.ts";
import { indexFromMaps } from "../../../load.ts";
import { graphFromSources } from "../../../prepared-delivery/fixture.ts";
import { withFiles } from "../fixture.ts";

it("groups callees, definitions, bindings and source under one repository scope", () => {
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

    const graph = indexFromMaps(
      [
        { ...app, repo: "app" },
        { ...dep, repo: "dep" },
      ],
      { root },
    );

    const text = await collectDelivery(
      graph,
      "callees",
      { queries: [{ repo: "app", file: "host.js", symbol: "host" }] },
    );

    assert.match(text, /^host\s+host\.js:1:.* repo app\s+/);
    assert.match(text, /calls=2/);
    assert.match(text, /definitions=2 new=2 prior=0/);

    assert.equal(
      (text.match(/\brepo app\b/g) ?? []).length,
      3,
      text,
    );

    assert.match(text, /^repo app$/m);
    assert.doesNotMatch(text, /source .*\brepo dep\b/m);

    assert.equal(
      (text.match(/^repo dep$/gm) ?? []).length,
      1,
      text,
    );

    assert.deepEqual(sourceRanges(text, "host.js"), ["source host.js:1-4"]);
    assert.deepEqual(sourceRanges(text, "local.js"), ["source local.js:1-1"]);

    const section = text.slice(
      text.indexOf("\nrepo dep\n") + "\nrepo dep\n".length,
    );

    assert.match(section, /^ definitions$/m);
    assert.match(section, /^   via remote host\.js:2 repo app$/m);
    assert.match(text, /^   via local host\.js:3$/m);
    assert.match(section, /^ binding remote binding\.js:1:/m);

    assert.deepEqual(sourceRanges(section, "target.js"), [
      "source target.js:1-1",
    ]);

    assert.match(section, /^1 function remoteTarget\(\)/m);

    assert.ok(
      section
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
