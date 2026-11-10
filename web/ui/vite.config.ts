import { createRequire } from "node:module";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, type ViteDevServer } from "vite";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

const rootRequire = createRequire(path.join(repoRoot, "package.json"));

const betterSqlite = pathToFileURL(rootRequire.resolve("better-sqlite3")).href;

const sqliteVec = pathToFileURL(
  path.join(path.dirname(rootRequire.resolve("sqlite-vec")), "index.mjs"),
).href;

type SliceHandle = (
  req: IncomingMessage,
  res: ServerResponse,
  next: (err?: unknown) => void,
) => void;

function nativeModule(id: string): string | undefined {
  if (id === "better-sqlite3") {
    return betterSqlite;
  }

  if (id === "sqlite-vec") {
    return sqliteVec;
  }

  return undefined;
}

function readHandle(loaded: unknown): SliceHandle {
  if (typeof loaded !== "object" || loaded === null || !("slicesMiddleware" in loaded)) {
    throw new Error("нет middleware срезов");
  }

  const handle = loaded.slicesMiddleware;

  if (typeof handle !== "function") {
    throw new Error("нет middleware срезов");
  }

  return handle as SliceHandle;
}

function graphSlices(): Plugin {
  return {
    name: "graph-slices",
    apply: "serve",
    enforce: "pre",
    resolveId(id, importer, options) {
      if (!options?.ssr || importer == null) {
        return null;
      }

      const externalId = nativeModule(id);

      if (!externalId) {
        return null;
      }

      return { id: externalId, external: true };
    },
    configureServer(server) {
      mountSlices(server);
    },
  };
}

function wantsSlices(url: string): boolean {
  const pathName = url.split("?")[0] ?? "";

  return (
    pathName === "/api/search" ||
    pathName === "/api/search/suggest" ||
    pathName === "/api/worlds" ||
    pathName.startsWith("/api/worlds/") ||
    pathName.startsWith("/api/w/")
  );
}

function mountSlices(server: ViteDevServer): void {
  let inflight: Promise<SliceHandle> | undefined;

  const ready = (): Promise<SliceHandle> => {
    const pending = server
      .ssrLoadModule("/server/slices.ts")
      .then((loaded) => readHandle(loaded));

    inflight = pending;

    return pending.finally(() => {
      if (inflight === pending) {
        inflight = undefined;
      }
    });
  };

  server.middlewares.use((req, res, next) => {
    const url = req.url ?? "";

    if (!wantsSlices(url)) {
      next();

      return;
    }

    const pending = inflight ?? ready();

    pending
      .then((handle) => {
        handle(req, res, next);
      })
      .catch((err: unknown) => {
        console.error(err);

        if (res.headersSent) {
          next(err);

          return;
        }

        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json; charset=utf-8");

        res.end(
          JSON.stringify({
            code: "ioError",
            message: "Сбой ввода-вывода",
          }),
        );
      });
  });
}

export default defineConfig({
  plugins: [react(), tailwindcss(), graphSlices()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    host: true,
    fs: {
      allow: [repoRoot],
    },
  },
  ssr: {
    external: ["better-sqlite3", "sqlite-vec"],
  },
});
