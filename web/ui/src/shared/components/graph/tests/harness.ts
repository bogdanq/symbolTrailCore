import assert from "node:assert/strict";
import path from "node:path";
import { createServer as createHttpServer } from "node:http";
import { mock, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { createReactHarness } from "@/shared/test/react";
import type { GraphCanvasProps } from "../types";
import type { stats as rendererStats, RenderedNode } from "./renderer";

function installViewport(h: Awaited<ReturnType<typeof createReactHarness>>) {
  let height = 1100;
  let measurements = 0;

  Object.defineProperties(h.window.HTMLElement.prototype, {
    clientWidth: { configurable: true, get: () => 1200 },
    clientHeight: { configurable: true, get: () => height },
    offsetWidth: {
      configurable: true,
      get() {
        measurements += 1;

        return Math.min(
          (this.textContent?.length ?? 0) * 7,
          Number.parseFloat(this.style.maxWidth) || Infinity,
        );
      },
    },
    offsetHeight: { configurable: true, get: () => 18 },
  });

  return {
    setHeight(value: number) {
      height = value;
    },
    labelMeasurements: () => measurements,
  };
}

async function graphServer() {
  const uiRoot = fileURLToPath(new URL("../../../../../", import.meta.url));
  const renderer = fileURLToPath(new URL("./renderer.ts", import.meta.url));

  return createServer({
    configFile: false,
    root: uiRoot,
    server: { middlewareMode: true, hmr: { server: createHttpServer() } },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: { "@": path.join(uiRoot, "src") } },
    plugins: [
      {
        name: "test-renderer",
        enforce: "pre",
        transform(code, id) {
          if (
            !id.includes("/shared/components/graph/") ||
            id.includes("/graph/tests/")
          )
            return null;

          return code.replace('from "three";', 'from "virtual:test-renderer";');
        },
        resolveId(id) {
          return id === "virtual:test-renderer" ? renderer : null;
        },
      },
    ],
  });
}

export async function createGraphHarness(t: TestContext) {
  const h = await createReactHarness();
  t.after(() => h.close());
  const viewport = installViewport(h);
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;

  const animation = mock.method(
    globalThis,
    "requestAnimationFrame",
    (callback: FrameRequestCallback) => {
      frameId += 1;
      frames.set(frameId, callback);

      return frameId;
    },
  );

  const cancel = mock.method(
    globalThis,
    "cancelAnimationFrame",
    (id: number) => {
      frames.delete(id);
    },
  );

  t.after(() => animation.mock.restore());
  t.after(() => cancel.mock.restore());
  const server = await graphServer();
  t.after(() => server.close());

  const module = await server.ssrLoadModule(
    "/src/shared/components/graph-canvas.tsx",
  );

  const GraphCanvas =
    module.GraphCanvas as typeof import("../../graph-canvas").GraphCanvas;

  const { stats } = (await server.ssrLoadModule("virtual:test-renderer")) as {
    stats: typeof rendererStats;
  };

  function stepFrame(): void {
    const callbacks = [...frames.values()];
    frames.clear();

    h.React.act(() => {
      for (const callback of callbacks) callback(0);
    });
  }

  function frame(): void {
    if (h.container.querySelector("canvas") === null) {
      stepFrame();
      stepFrame();
    }

    stepFrame();
  }

  return {
    ...h,
    ...graphDriver(h, GraphCanvas),
    stats,
    frame,
    stepFrame,
    ...viewport,
  };
}

function graphDriver(
  h: Awaited<ReturnType<typeof createReactHarness>>,
  GraphCanvas: typeof import("../../graph-canvas").GraphCanvas,
) {
  let current: GraphCanvasProps | undefined;

  async function render(props: GraphCanvasProps): Promise<void> {
    current = props;
    await h.render(h.React.createElement(GraphCanvas, props));
  }

  async function update(props: Partial<GraphCanvasProps>): Promise<void> {
    assert.ok(current);
    await render({ ...current, ...props });
  }

  function pointer(
    type: string,
    point: { x: number; y: number },
    target: "canvas" | "root" | "window" = "canvas",
  ): void {
    const receiver =
      target === "window"
        ? h.window
        : target === "root"
          ? h.container.firstElementChild
          : canvas();

    assert.ok(receiver);

    receiver.dispatchEvent(
      new h.window.PointerEvent(type, {
        button: 0,
        clientX: point.x,
        clientY: point.y,
        pointerType: "mouse",
        bubbles: true,
      }),
    );
  }

  function canvas() {
    const element = h.container.querySelector("canvas");
    assert.ok(element);

    element.getBoundingClientRect = () =>
      new h.window.DOMRect(
        0,
        0,
        1200,
        h.container.clientHeight,
      );

    return element;
  }

  return {
    render,
    unmount: () => h.render(null),
    update,
    pointer,
    canvas,
    hover: (point: Pick<RenderedNode, "x" | "y">) =>
      pointer("pointermove", point),
  };
}

export type GraphHarness = Awaited<ReturnType<typeof createGraphHarness>>;
