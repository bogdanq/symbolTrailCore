import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";

export function fixture(test: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "js-project-configs-"));
  const previous = process.env.FILEGRAPH_TSC_CONFIG;
  delete process.env.FILEGRAPH_TSC_CONFIG;

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_TSC_CONFIG;

    else process.env.FILEGRAPH_TSC_CONFIG = previous;

    fs.rmSync(root, { recursive: true, force: true });
  });

  fs.writeFileSync(path.join(root, "tsconfig.json"), '{"files":[]}');

  const configure = (name: string, target: string) =>
    fs.writeFileSync(
      path.join(
        root,
        name,
        "tsconfig.json",
      ),
      JSON.stringify({
        compilerOptions: {
          noEmit: true,
          types: [],
          baseUrl: ".",
          module: "ESNext",
          paths: { "@value": [`./${target}`] },
        },
        include: ["*.ts"],
        exclude: ["excluded.ts"],
      }),
    );

  for (const name of ["a", "b"]) {
    fs.mkdirSync(path.join(root, name));

    for (const file of ["first.ts", "second.ts"]) {
      fs.writeFileSync(
        path.join(
          root,
          name,
          file,
        ),
        "export function pick() { return 1; }\n",
      );
    }

    fs.writeFileSync(
      path.join(
        root,
        name,
        "entry.ts",
      ),
      "import { pick } from '@value'; export const result = pick();\n",
    );

    configure(name, name === "a" ? "first.ts" : "second.ts");
  }

  fs.writeFileSync(
    path.join(root, "a/excluded.ts"),
    "export function extra() { return 3; }\n",
  );

  return { root, configure };
}

export function libraryFixture(root: string) {
  const entry = path.join(root, "entry.ts");
  const library = path.join(root, "node_modules/library");
  fs.mkdirSync(library, { recursive: true });
  const manifest = path.join(library, "package.json");
  const first = path.join(library, "first.d.ts");
  const second = path.join(library, "second.d.ts");
  fs.writeFileSync(first, "export function pick(): 1;");
  fs.writeFileSync(second, "export function pick(): 2;");

  fs.writeFileSync(
    manifest,
    JSON.stringify({ name: "library", exports: "./first.d.ts" }),
  );

  fs.writeFileSync(
    path.join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        noLib: true,
        types: [],
        module: "ESNext",
        moduleResolution: "Bundler",
      },
      files: ["entry.ts"],
    }),
  );

  fs.writeFileSync(
    entry,
    'import { pick } from "library"; export const result = pick();',
  );

  return { entry, manifest, first, second };
}
