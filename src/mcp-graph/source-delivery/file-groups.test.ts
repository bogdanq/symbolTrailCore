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
            "context",
            { queries: [query] },
            session,
          );

          const text = await runCardTool(
            graph,
            "context",
            { queries: [{ ...query, more: "all" }] },
            session,
          );

          const own = text.indexOf("\nrepo beta\n");
          assert.ok(own >= 0, text);

          assert.match(
            text.slice(own),
            new RegExp(
              `^\\[SOURCE\\] src/host\\.${extension}\\n context already delivered 1-7$`,
              "m",
            ),
          );

          assert.doesNotMatch(
            text,
            /^\[SOURCE\] src\/(?:local|target)\.[jt]s$/m,
          );

          assert.match(
            text,
            /call target.*→ target src\/target\.[jt]s:1.*repo alpha/,
          );

          assert.doesNotMatch(
            text,
            /context already delivered .*src\/|^(alpha|beta)$/m,
          );

          assert.equal(
            (text.match(/context already delivered/g) ?? []).length,
            1,
          );
        }
      },
    ));
}
