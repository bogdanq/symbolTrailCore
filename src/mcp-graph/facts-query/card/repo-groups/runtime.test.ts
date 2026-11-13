import assert from "node:assert/strict";
import { it } from "node:test";
import { TOOL_NAMES, type ToolName } from "../../../dispatch.ts";
import { cases, emptyCases, scopedCases } from "./integration-cases.ts";
import {
  assertFixtureCounts,
  assertRuntimeCard,
  assertRuntimeDelivery,
} from "./runtime-assertions.ts";
import { withRuntimeFixture } from "./runtime-fixture.ts";

const fields: Record<ToolName, string[]> = {
  callers: ["file", "symbol", "line", "repo", "more"],
  callees: ["file", "symbol", "line", "repo", "more"],
  find: [
    "name",
    "q",
    "issue",
    "sha",
    "raw",
    "file",
    "line",
    "column",
    "repo",
    "more",
  ],
  shape: [
    "name",
    "argsCount",
    "object",
    "isNew",
    "form",
    "file",
    "repo",
    "more",
  ],
  cycles: ["file", "repo", "scope", "more"],
  dead: ["src", "repo", "more"],
  review: ["files", "repo", "more"],
  map: ["prefix", "q", "repo", "more"],
};

function schemaObject(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));

  return value as Record<string, unknown>;
}

for (const extension of ["js", "ts"] as const) {
  it(
    `checks all cards against three indexed Git repositories through fresh MCP and CLI (${extension})`,
    { timeout: 180_000 },
    () =>
      withRuntimeFixture(extension, async (fixture) => {
        const catalog = await fixture.client.listTools();

        assert.deepEqual(
          catalog.tools.map((tool) => tool.name).sort(),
          [...TOOL_NAMES].sort(),
        );

        for (const tool of catalog.tools) {
          const schema = tool.inputSchema;
          const queries = schemaObject(schema.properties?.queries);

          assert.equal(schema.type, "object");
          assert.equal(schema.additionalProperties, false);
          assert.deepEqual(schema.required, ["queries"]);

          assert.deepEqual(Object.keys(schema.properties ?? {}), ["queries"]);

          assert.equal(queries.type, "array");
          assert.equal(queries.minItems, 1);
          assert.equal(queries.maxItems, 8);

          const item = schemaObject(queries.items);

          assert.equal(item.additionalProperties, false);

          assert.deepEqual(
            Object.keys(schemaObject(item.properties)).sort(),
            [...fields[tool.name as ToolName]].sort(),
          );

          assert.equal(tool.outputSchema, undefined);
        }

        const selections = [
          ...cases(extension),
          {
            tool: "map",
            query: { prefix: `src/target.${extension}`, more: "all" },
            content: /fanIn=6/,
          },
          {
            tool: "map",
            query: {
              prefix: `src/target.${extension}`,
              repo: "alpha",
              more: "all",
            },
            content: /fanIn=6/,
          },
          { tool: "cycles", query: {}, content: /^cycles 6/m },
        ];

        for (const card of selections) {
          const tool = card.tool as ToolName;

          const text = await assertRuntimeCard(
            fixture,
            tool,
            [card.query],
          );

          assert.match(text, card.content);

          assertFixtureCounts(
            tool,
            text,
            card.query,
          );

          const batch = await assertRuntimeCard(
            fixture,
            tool,
            [card.query, card.query],
          );

          const blocks = batch.split(/^\[\d+\]\n/gm).slice(1);
          assert.equal(blocks.length, 2);

          assert.equal(blocks[0].trimEnd(), text);

          for (const [index, block] of blocks.entries()) {
            assert.match(block, card.content);

            assertFixtureCounts(
              tool,
              block,
              card.query,
              index === 0,
            );
          }

          if (tool === "callers") {
            await assertRuntimeDelivery(
              fixture,
              card.query,
              text,
            );
          }
        }

        for (const card of [
          ...scopedCases(extension),
          ...emptyCases(extension),
        ]) {
          const text = await assertRuntimeCard(
            fixture,
            card.tool as ToolName,
            [card.query],
          );

          assert.match(text, card.content);

          if (card.tool === "map" && card.query.repo === "alpha") {
            assertFixtureCounts(
              "map",
              text,
              card.query,
            );
          }
        }

        const scoped = await assertRuntimeCard(
          fixture,
          "find",
          fixture.names.map((repo) => ({ name: "host", raw: true, repo })),
        );

        assert.equal((scoped.match(/^points=1 files=1/gm) ?? []).length, 3);

        const emptyCycles = await assertRuntimeCard(
          fixture,
          "cycles",
          [{ scope: "repo" }],
        );

        assert.match(emptyCycles, /^cycles repo 0$/);

        const filteredShape = await assertRuntimeCard(
          fixture,
          "shape",
          [{ name: "target", argsCount: 0, isNew: false }],
        );

        assert.match(filteredShape, /^target calls=9 files=6$/m);

        for (const card of selections) {
          const invalid = {
            queries: [card.query, { ...card.query, unexpected: true }],
          };

          const response = await fixture.client.callTool({
            name: card.tool,
            arguments: invalid,
          });

          assert.equal(response.isError, true);

          const cli = fixture.cli(card.tool, invalid);

          assert.equal(cli.error, undefined);
          assert.equal(cli.status, 1);
          assert.match(cli.stdout, /^invalid-input: queries\[1\]/);
        }

        for (const tool of ["find", "map"] as const) {
          const response = await fixture.client.callTool({
            name: tool,
            arguments: { queries: [{}] },
          });

          const cli = fixture.cli(tool, { queries: [{}] });

          assert.equal(response.isError, true);
          assert.equal(cli.status, 1);
          assert.match(cli.stdout, /^invalid-input: queries\[0\]/);
        }
      }),
  );
}
