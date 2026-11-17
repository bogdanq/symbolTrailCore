import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const uiConfig = path.join(root, "web/ui/tsconfig.json");
const [selection = "all", ...options] = process.argv.slice(2);

const suites = {
  core: ["src", "tests"],
  ui: ["web/ui/src"],
  http: ["web/ui/server"],
  "page-hooks": ["web/ui/src/pages/tests/page-hooks.test.ts"],
};

function testFiles(directory) {
  if (directory.endsWith(".test.ts")) return [directory];

  return readdirSync(path.join(root, directory), {
    withFileTypes: true,
  }).flatMap((entry) => {
    const file = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      if (["node_modules", "agent-workflows"].includes(entry.name)) {
        return [];
      }

      return testFiles(file);
    }

    return entry.isFile() && entry.name.endsWith(".test.ts") ? [file] : [];
  });
}

const selected = selection === "all" ? ["core", "ui", "http"] : [selection];

if (selected.some((suite) => !Object.hasOwn(suites, suite))) {
  throw new Error(`Неизвестный набор проверок: ${selection}`);
}

for (const suite of selected) {
  const files = suites[suite].flatMap(testFiles).sort();

  if (files.length === 0) throw new Error(`Не найдены тесты: ${suite}`);

  console.log(`\n${suite}: ${files.length} файлов`);

  const env = { ...process.env };

  // Вложенный CLI должен запускать самостоятельный test runner Node.
  delete env.NODE_TEST_CONTEXT;

  env.TSX_TSCONFIG_PATH =
    suite === "core" ? path.join(root, "tsconfig.json") : uiConfig;

  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "--test", "--test-concurrency=1", ...options, ...files],
    { cwd: root, env, stdio: "inherit" },
  );

  if (result.error) throw result.error;

  if (result.signal) {
    process.kill(process.pid, result.signal);

    break;
  }

  if (result.status !== 0) process.exitCode = result.status ?? 1;
}
