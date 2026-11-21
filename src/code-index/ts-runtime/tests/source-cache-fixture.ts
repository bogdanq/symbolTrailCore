import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";

export function fixture(test: TestContext, extension = "ts") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "worker-ast-cache-"));
  const previous = process.env.FILEGRAPH_TSC_CONFIG;
  delete process.env.FILEGRAPH_TSC_CONFIG;

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_TSC_CONFIG;

    else process.env.FILEGRAPH_TSC_CONFIG = previous;

    fs.rmSync(root, { recursive: true, force: true });
  });

  const entry = path.join(root, `entry.${extension}`);
  fs.writeFileSync(entry, 'import { pick } from "@pick"; pick();');

  for (const name of ["first", "second"]) {
    fs.writeFileSync(
      path.join(root, `${name}.${extension}`),
      `export function pick() { return { ${name}: 1 }; }`,
    );

    fs.writeFileSync(
      path.join(root, `${name}.json`),
      JSON.stringify({
        compilerOptions: {
          noLib: true,
          noEmit: true,
          types: [],
          module: "ESNext",
          baseUrl: root,
          paths: { "@pick": [`./${name}.${extension}`] },
        },
        files: [`entry.${extension}`],
      }),
    );
  }

  return { root, entry };
}
