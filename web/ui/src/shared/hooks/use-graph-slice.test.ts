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

it("aborts obsolete graph requests and ignores their late responses", async () => {
  const h = await createReactHarness();

  const requests = new Map<
    string,
    {
      signal: AbortSignal | null | undefined;
      finish: (response: Response) => void;
    }
  >();

  const fetchMock = mock.method(
    globalThis,
    "fetch",
    (input: string | URL | Request, init?: RequestInit) => {
      const prefix =
        new URL(String(input), "http://localhost").searchParams.get("prefix") ??
        "";

      return new Promise<Response>((finish) => {
        requests.set(prefix, { signal: init?.signal, finish });
      });
    },
  );

  try {
    const { useGraphSlice } = await import("./use-graph-slice");
    let model: ReturnType<typeof useGraphSlice> | undefined;

    function Probe({ prefix }: { prefix: string }) {
      model = useGraphSlice(
        "world",
        { kind: "repo-map", repo: "app", prefix },
        true,
      );

      return null;
    }

    function response(id: string): Response {
      return Response.json({
        nodes: [{ id, label: id, type: "file" }],
        edges: [],
        heat: [],
        layout: "graph",
        totalNodes: 1,
        totalEdges: 0,
        cycles: 0,
      });
    }

    await h.render(h.React.createElement(Probe, { prefix: "old" }));
    await h.waitFor(() => requests.has("old"));
    await h.render(h.React.createElement(Probe, { prefix: "new" }));
    await h.waitFor(() => requests.has("new"));
    assert.equal(requests.get("old")?.signal?.aborted, true);
    await h.React.act(async () => requests.get("new")?.finish(response("new")));
    await h.waitFor(() => model?.nodes[0]?.id === "new");
    await h.React.act(async () => requests.get("old")?.finish(response("old")));
    assert.equal(model?.nodes[0]?.id, "new");
    assert.equal(model?.status, "success");
    await h.render(h.React.createElement(Probe, { prefix: "cancelled" }));
    await h.waitFor(() => requests.has("cancelled"));
    await h.render(h.React.createElement("div"));
    assert.equal(requests.get("cancelled")?.signal?.aborted, true);
  }

  finally {
    fetchMock.mock.restore();
    await h.close();
  }
});
