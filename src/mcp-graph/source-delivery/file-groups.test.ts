import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../dispatch.ts";
import { withIntegrationFixture } from "../facts-query/card/repo-groups/integration-fixture.ts";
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
}
