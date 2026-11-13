import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../dispatch.ts";
import { withIntegrationFixture } from "../facts-query/card/repo-groups/integration-fixture.ts";
import { withFiles } from "../facts-query/card/fixture.ts";
import { graphFromSources } from "../prepared-delivery/fixture.ts";
import { SourceDeliverySession } from "./session.ts";

for (const extension of ["js", "ts"] as const) {
  it(`keeps context notices inside source file groups with explicit repository headings (${extension})`, () =>
    withIntegrationFixture(
      extension,
      2,
      async ({ maps, sql }) => {
        for (const graph of [maps, sql]) {
          const session = new SourceDeliverySession();

          const query = {
            file: `src/host.${extension}`,
            symbol: "host",
            repo: "beta",
          };

          await runCardTool(
            graph,
            "callees",
            { queries: [query] },
            session,
          );

          const text = await runCardTool(
            graph,
            "callees",
            { queries: [{ ...query, more: "all" }] },
            session,
          );

          const own = text.indexOf("\nrepo beta\n");
          const foreign = text.indexOf("\nrepo alpha\n");
          assert.ok(own >= 0 && foreign > own, text);

          assert.match(
            text.slice(own, foreign),
            new RegExp(
              `^\\[SOURCE\\] src/host\\.${extension}\\n context already delivered 1-7$`,
              "m",
            ),
          );

          assert.match(
            text.slice(own, foreign),
            new RegExp(
              `^\\[SOURCE\\] src/local\\.${extension}\\n context already delivered 1$`,
              "m",
            ),
          );

          assert.match(
            text.slice(foreign),
            new RegExp(
              `^\\[SOURCE\\] src/target\\.${extension}\\n context already delivered 1$`,
              "m",
            ),
          );

          assert.doesNotMatch(
            text,
            /context already delivered .*src\/|^(alpha|beta)$/m,
          );

          assert.equal(
            (text.match(/context already delivered/g) ?? []).length,
            3,
          );
        }
      },
    ));

  it(`keeps identical snippet paths in separate repository file groups (${extension})`, () =>
    withIntegrationFixture(
      extension,
      2,
      async ({ sql }) => {
        const session = new SourceDeliverySession();
        const query = { name: "target" };

        await runCardTool(
          sql,
          "shape",
          { queries: [query] },
          session,
        );

        const text = await runCardTool(
          sql,
          "shape",
          { queries: [{ ...query, more: "all" }] },
          session,
        );

        for (const repo of ["alpha", "beta"]) {
          const body = text.split(`\nrepo ${repo}\n`)[1]?.split("\nrepo ")[0];
          assert.ok(body, text);

          assert.match(body, new RegExp(`^  src/host\\.${extension} 2$`, "m"));

          assert.match(body, /^   context already delivered 4-5$/m);

          assert.match(
            body,
            new RegExp(`^  src/host\\.test\\.${extension} 1$`, "m"),
          );

          assert.match(body, /^   context already delivered 2$/m);

          const files = body.split(/(?=^  src\/)/m);

          const host = files.find((file) =>
            file.startsWith(`  src/host.${extension} 2\n`),
          );

          const test = files.find((file) =>
            file.startsWith(`  src/host.test.${extension} 1\n`),
          );

          assert.ok(host && test, body);
          assert.match(host, /^   context already delivered 4-5$/m);
          assert.doesNotMatch(host, /^   context already delivered 2$/m);
          assert.match(test, /^   context already delivered 2$/m);
          assert.doesNotMatch(test, /^   context already delivered 4-5$/m);
        }

        assert.doesNotMatch(text, /context already delivered .*src\//);

        assert.equal(
          (text.match(/context already delivered/g) ?? []).length,
          4,
        );

        assert.doesNotMatch(text, /target\(\);|target\(1\);/);
      },
    ));
}

it("keeps notices local to each form when one file occurs in several sections", () => {
  const sources = {
    "a.js": [
      "function target() {}",
      "const object = { target };",
      "function host() {",
      "  target();",
      "  object.target();",
      "}",
    ].join("\n"),
  };

  return withFiles(sources, async (root) => {
    const graph = graphFromSources(root, sources);
    const session = new SourceDeliverySession();
    const args = { queries: [{ name: "target" }] };

    await runCardTool(
      graph,
      "shape",
      args,
      session,
    );

    const text = await runCardTool(
      graph,
      "shape",
      args,
      session,
    );

    for (const [form, line] of [
      ["object.target()", 5],
      ["target()", 4],
    ] as const) {
      const section = text.split(`\n ${form} 1\n`)[1]?.split(/\n \S/)[0];
      assert.ok(section, text);
      assert.match(section, /^  a\.js 1$/m);

      assert.match(
        section,
        new RegExp(`^   context already delivered ${line}$`, "m"),
      );
    }

    assert.equal((text.match(/context already delivered/g) ?? []).length, 2);

    assert.doesNotMatch(
      text,
      /context already delivered a\.js|context already delivered 4-5/,
    );
  });
});
