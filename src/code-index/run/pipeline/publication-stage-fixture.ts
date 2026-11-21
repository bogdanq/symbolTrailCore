import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function stagedRootFixture() {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "publication-staged-test-"),
  );

  const source = path.join(root, "source");
  fs.mkdirSync(source);
  const second = path.join(root, "second");
  fs.mkdirSync(second);

  fs.writeFileSync(
    path.join(source, "entry.ts"),
    [
      'import { value } from "./value";',
      "export function entry(argument: number) { return value(argument); }",
    ].join("\n"),
  );

  fs.writeFileSync(
    path.join(source, "value.ts"),
    'import { foreign } from "fixture-library";\nexport function value(argument: number) { return foreign(argument); }\n',
  );

  const library = path.join(
    source,
    "node_modules",
    "fixture-library",
  );

  fs.mkdirSync(library, { recursive: true });

  fs.writeFileSync(
    path.join(library, "package.json"),
    '{"name":"fixture-library","types":"index.d.ts"}',
  );

  fs.writeFileSync(
    path.join(library, "index.d.ts"),
    "export function foreign(argument: number): number;\n",
  );

  return { root, source, second };
}
