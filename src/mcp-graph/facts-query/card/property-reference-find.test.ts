/** Find сохраняет оба смысла shorthand без доступного исходника. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withIndexedSource } from "./property-reference-fixture";
import { collectDelivery } from "../../context-delivery-fixture";
import { parseMcpCall } from "../../cli/parse-call";
import { setCardLimits } from "./shared/limits";

it("find сохраняет оба смысла shorthand и точные адреса без исходника", async () => {
  const file = "entry.ts";

  const code = `type Options = { handler: () => void };
export function handler() {}
function consume(options: Options) { void options; }
export function run() { consume({ handler }); }
`;

  await withIndexedSource(
    file,
    code,
    async (maps, sql, factsMap) => {
      const mapFile = maps.fileMap[file];
      const sqlFile = sql.graphs[0]?.fileMap[file];
      const group = factsMap[file];
      assert.ok(mapFile && sqlFile && group);
      mapFile.absPath = "/missing/property-reference-sites.ts";
      sqlFile.absPath = "/missing/property-reference-sites.ts";

      const key = group.facts.find(
        (fact) => fact.referenceKind === "property-key",
      );

      assert.ok(key);

      for (const source of [maps, sql]) {
        setCardLimits(source, { FIND_NAME: 1 });

        const first = await collectDelivery(
          source,
          "find",
          {
            queries: [{ name: "handler", file, raw: true }],
          },
        );

        assert.match(first, /total 4.*shown 1.*remaining 3/);
        const page = first.match(/^page (.+)$/m);
        assert.ok(page, first);
        const token = page[1];
        assert.ok(token);
        const next = parseMcpCall(token);
        assert.ok(!("error" in next));

        const rest = await collectDelivery(
          source,
          next.tool,
          next.args,
        );

        assert.match(rest, /total 4.*start 1.*shown 3.*complete/);
        const text = first + "\n" + rest;

        assert.ok(
          text.includes(`key handler @${key.name_start}-${key.name_end}`),
          text,
        );

        assert.ok(
          text.includes(`ref handler @${key.name_start}-${key.name_end}`),
          text,
        );
      }
    },
  );
});
