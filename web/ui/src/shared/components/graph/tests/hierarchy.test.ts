import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness } from "./harness";
import { deepGraph, graphProps, nestedGraph } from "./fixtures";
import { checkBorders, settle, visibleTexts, zoom } from "./assertions";

it("renders repo, folder and file labels in graph, folders and heat modes", async (t) => {
  const h = await createGraphHarness(t);

  for (const layout of ["graph", "folders", "heat"] as const) {
    await h.render(nestedGraph(layout));
    h.frame();

    if (layout !== "heat")
      assert.ok(h.stats.nodes.every((point) => point.color === "0ea5e9"));

    for (const text of ["project", "src", "feature"])
      assert.ok(visibleTexts(h).includes(text), `${layout}: ${text}`);

    if (layout !== "heat") {
      assert.ok(visibleTexts(h).includes("a.ts"));
      assert.ok(visibleTexts(h).includes("b.ts"));
    }
  }
});

it("relayouts unchanged ids when folder metadata changes, preserving an empty folder", async (t) => {
  const h = await createGraphHarness(t);

  for (const folder of [undefined, ""]) {
    await h.render(
      graphProps({
        nodes: [
          {
            id: "project:dir/src",
            label: "target",
            type: "file",
            repo: "owner",
            folder,
          },
        ],
      }),
    );

    h.frame();
    assert.ok(visibleTexts(h).includes("owner"));
    assert.equal(visibleTexts(h).includes("dir"), folder === undefined);
  }
});

it("keeps nested frame borders and edge shafts thin during and after zoom", async (t) => {
  const h = await createGraphHarness(t);
  h.setHeight(360);
  await h.render(deepGraph());
  h.frame();

  for (const direction of ["дальше", "ближе"]) {
    await zoom(
      h,
      direction,
      40,
    );

    h.frame();
    checkBorders(h);
    await settle(h);
    h.frame();
    checkBorders(h);
  }
});
