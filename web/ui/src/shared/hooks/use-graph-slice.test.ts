import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { createReactHarness } from "@/shared/test/react";

it("fetches the whole scoped graph once, keeps it stable and retries failed scopes", async () => {
  const h = await createReactHarness();
  const requests: URL[] = [];
  let attempts = 0;

  const fetchMock = mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      requests.push(url);
      assert.equal(init?.method ?? "GET", "GET");
      assert.equal(url.searchParams.has("cursor"), false);
      assert.equal(url.searchParams.has("anchor"), false);
      const hidden = url.searchParams.get("test") === "0";

      if (hidden && attempts++ === 0)
        return Response.json({ message: "graph failed" }, { status: 500 });

      const ids = hidden
        ? ["filtered"]
        : Array.from({ length: 230 }, (_, index) => String(index));

      return Response.json({
        nodes: ids.map((id) => ({ id, label: id, type: "file" })),
        edges: [],
        heat: [],
        layout: "graph",
        totalNodes: ids.length,
        totalEdges: 0,
        cycles: 7,
      });
    },
  );

  try {
    const { useGraphSlice } = await import("./use-graph-slice");
    let model: ReturnType<typeof useGraphSlice> | undefined;

    function Probe({ hidden }: { hidden: boolean }) {
      model = useGraphSlice(
        "world",
        { kind: "world-files", hideTest: hidden },
        true,
      );

      return null;
    }

    await h.render(h.React.createElement(Probe, { hidden: false }));
    await h.waitFor(() => model?.nodes.length === 230);
    const initial = model;
    await h.render(h.React.createElement(Probe, { hidden: false }));
    assert.equal(model, initial);
    assert.equal(requests.length, 1);
    await h.render(h.React.createElement(Probe, { hidden: true }));
    await h.waitFor(() => model?.status === "error");
    assert.equal(model?.nodes.length, 0);
    await h.React.act(async () => model?.onRetry());
    await h.waitFor(() => model?.nodes.length === 1);
    assert.equal(model?.nodes[0]?.id, "filtered");
    assert.equal(model?.cycles, 7);
    assert.equal(requests.length, 3);
  }

  finally {
    fetchMock.mock.restore();
    await h.close();
  }
});
