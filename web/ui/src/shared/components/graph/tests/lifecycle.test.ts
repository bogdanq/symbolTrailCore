import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness } from "./harness";
import { circleGraph } from "./fixtures";
import { settle, zoom } from "./assertions";

it("cancels pending frames and zoom updates on unmount and recreates an independent scene", async (t) => {
  const h = await createGraphHarness(t);
  await h.render(circleGraph());
  h.frame();
  const canvas = h.canvas();
  const meshIds = h.stats.meshIds;
  const renders = h.stats.renders;
  await zoom(h, "ближе");
  await h.unmount();
  h.frame();
  await settle(h);
  assert.equal(h.stats.renders, renders);
  assert.equal(canvas.isConnected, false);
  assert.equal(h.container.childElementCount, 0);
  await h.render(circleGraph());
  h.frame();
  assert.equal(h.stats.renders, renders + 1);
  assert.notDeepEqual(h.stats.meshIds, meshIds);
});
