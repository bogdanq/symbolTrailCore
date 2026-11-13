import assert from "node:assert/strict";
import path from "node:path";
import { it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";
import { createReactHarness } from "@/shared/test/react";
import type { GraphCanvasProps } from "./graph-canvas";

it("renders graph changes and panning while leaving an idle scene untouched", async () => {
  const h = await createReactHarness();
  const uiRoot = fileURLToPath(new URL("../../../", import.meta.url));

  const three = fileURLToPath(
    new URL("../src/Three.js", import.meta.resolve("three")),
  );

  let frame: FrameRequestCallback | undefined;

  const animation = mock.method(
    globalThis,
    "requestAnimationFrame",
    (callback: FrameRequestCallback) => {
      frame = callback;

      return 1;
    },
  );

  // Подменяется только GPU: компоновка, события, камера и подписи настоящие.
  const server = await createServer({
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
          if (!id.endsWith("/graph-canvas.tsx")) return null;

          return code.replace('from "three";', 'from "virtual:test-renderer";');
        },
        resolveId(id) {
          return id === "virtual:test-renderer" ? "\0test-renderer" : null;
        },
        load(id) {
          if (id !== "\0test-renderer") return null;

          return `
          export * from ${JSON.stringify(three)};
          import { Vector3 as BaseVector3 } from ${JSON.stringify(three)};
          export const stats = {
            renders: 0, projects: 0, meshIds: [], nodeUpdates: 0, nodeColors: 0
          };
          export class Vector3 extends BaseVector3 {
            project(camera) {
              stats.projects += 1;
              return super.project(camera);
            }
          }
          export class WebGLRenderer {
            domElement = document.createElement('canvas');
            setClearColor() {}
            setPixelRatio() {}
            setSize() {}
            render(scene, camera) {
              scene.updateMatrixWorld();
              camera.updateMatrixWorld();
              stats.renders += 1;
              stats.meshIds = scene.children
                .filter(child => child.isInstancedMesh)
                .map(mesh => mesh.uuid);
              for (const mesh of scene.children.filter(child => child.isInstancedMesh)) {
                if (mesh.renderOrder === 1) {
                  stats.nodeUpdates = mesh.instanceMatrix.updateRanges.reduce((sum, range) => sum + range.count, 0);
                  stats.nodeColors = mesh.instanceColor.updateRanges.reduce((sum, range) => sum + range.count, 0);
                }
                mesh.instanceMatrix.clearUpdateRanges();
                mesh.instanceColor?.clearUpdateRanges();
              }
            }
            dispose() {}
          }
        `;
        },
      },
    ],
  });

  try {
    Object.defineProperties(h.window.HTMLElement.prototype, {
      clientWidth: { configurable: true, get: () => 1200 },
      clientHeight: { configurable: true, get: () => 1100 },
    });

    const module = await server.ssrLoadModule(
      "/src/shared/components/graph-canvas.tsx",
    );

    const GraphCanvas =
      module.GraphCanvas as typeof import("./graph-canvas").GraphCanvas;

    const { stats } = (await server.ssrLoadModule("\0test-renderer")) as {
      stats: {
        renders: number;
        projects: number;
        meshIds: string[];
        nodeUpdates: number;
        nodeColors: number;
      };
    };

    const props: GraphCanvasProps = {
      layout: "graph",
      nodes: Array.from({ length: 1000 }, (_, index) => ({
        id: `node-${index}`,
        label: `node-${index}`,
        type: "symbol",
        file: `file-${Math.floor(index / 4)}.ts`,
      })),
      edges: [
        { from: "node-499", to: "node-500" },
        { from: "node-500", to: "node-501" },
      ],
      selected: null,
      onSelect: () => {},
    };

    await h.render(h.React.createElement(GraphCanvas, props));
    assert.ok(frame);
    frame(0);
    assert.equal(stats.renders, 1);
    assert.ok(stats.projects < 100);
    const meshIds = stats.meshIds;
    frame(16);
    assert.equal(stats.renders, 1);

    // Страница создаёт новый пустой массив heat при каждом ответе шторки.
    await h.render(h.React.createElement(GraphCanvas, { ...props, heat: [] }));
    frame(24);
    assert.equal(stats.renders, 1);

    const labels = () =>
      [...h.container.querySelectorAll("div[style]")].map((element) =>
        element.getAttribute("style"),
      );

    const initial = labels();
    assert.ok(initial.length > 0 && initial.length < 1000);
    assert.match(h.container.textContent ?? "", /file-\d+\.ts/);
    const root = h.container.firstElementChild;
    assert.ok(root);

    root.dispatchEvent(
      new h.window.PointerEvent("pointerdown", {
        button: 0,
        clientX: 100,
        clientY: 100,
        bubbles: true,
      }),
    );

    h.window.dispatchEvent(
      new h.window.PointerEvent("pointermove", {
        clientX: 140,
        clientY: 120,
      }),
    );

    frame(32);
    assert.equal(stats.renders, 2);
    assert.notDeepEqual(labels(), initial);
    frame(48);
    assert.equal(stats.renders, 2);
    h.window.dispatchEvent(new h.window.PointerEvent("pointerup"));

    await h.render(
      h.React.createElement(GraphCanvas, {
        ...props,
        heat: [],
        selected: "node-500",
      }),
    );

    frame(64);
    assert.equal(stats.renders, 3);
    assert.deepEqual(stats.meshIds, meshIds);

    const zoom = h.container.querySelector("button[aria-label='ближе']");
    assert.ok(zoom instanceof h.window.HTMLButtonElement);

    await h.React.act(async () => {
      zoom.click();
      await new Promise((resolve) => setTimeout(resolve, 180));
    });

    frame(80);
    assert.equal(stats.renders, 4);
    // При масштабировании меняются рамки, буферы узлов и связей сохраняются.
    assert.deepEqual(stats.meshIds.slice(0, 3), meshIds.slice(0, 3));
    const canvas = h.container.querySelector("canvas");
    assert.ok(canvas);
    canvas.dispatchEvent(new h.window.Event("webglcontextrestored"));
    frame(96);
    assert.equal(stats.renders, 5);

    await h.render(
      h.React.createElement(GraphCanvas, {
        ...props,
        selected: "node-501",
      }),
    );

    // Смена графа до следующего кадра заменяет частичные записи полной загрузкой.
    const nodes = props.nodes.map((node, index) =>
      index === 0 ? { ...node, id: "replacement" } : node,
    );

    await h.render(
      h.React.createElement(GraphCanvas, {
        ...props,
        nodes,
        selected: "node-501",
      }),
    );

    frame(112);
    assert.equal(stats.renders, 6);
    assert.equal(stats.meshIds[0], meshIds[0]);
    assert.equal(stats.nodeUpdates, nodes.length * 16);
    assert.equal(stats.nodeColors, nodes.length * 3);
  }

  finally {
    await h.close();
    animation.mock.restore();
    await server.close();
  }
});
