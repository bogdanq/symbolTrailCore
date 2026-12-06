import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));

await build({
  absWorkingDir: root,
  entryPoints: {
    index: "src/index.ts",
    watch: "src/cli/watch.ts",
    query: "src/mcp-graph/cli/index.ts",
    mcp: "src/mcp-graph/index.ts",
    ui: "web/ui/server/app.mjs",
    "parse-worker": "src/code-index/run/parse/parse-worker.ts",
    "semantic-worker": "src/code-index/run/resolve/worker.ts",
    "thread-worker": "src/code-index/run/resolve/thread-worker.ts",
    "watch-worker": "src/code-index/run/watch/worker.ts",
  },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20.19",
  packages: "external",
  tsconfig: "web/ui/tsconfig.server.json",
});

execFileSync(
  process.execPath,
  [
    fileURLToPath(
      new URL("../web/ui/node_modules/vite/bin/vite.js", import.meta.url),
    ),
    "build",
    "--outDir",
    fileURLToPath(new URL("../dist/web/", import.meta.url)),
    "--emptyOutDir",
  ],
  {
    cwd: fileURLToPath(new URL("../web/ui/", import.meta.url)),
    stdio: "inherit",
  },
);
