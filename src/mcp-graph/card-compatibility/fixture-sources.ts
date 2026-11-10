/** Исходники фиксированного мира: порядок файлов и текста входит в эталоны. */
export const neighborFiles = Array.from(
  { length: 22 },
  (_, index) => `neighbor${index}/use.js`,
);

const names = Array.from({ length: 151 }, (_, index) => `entry${index}`);

type SourceTemplate = string | ((repo: string) => string);

const sourceTemplates: Record<string, SourceTemplate> = {
  "area/api.js": [
    "export function target(value = 1) {",
    "  return helper(value);",
    "}",
    "function helper(value) { return value + 1; }",
    "export const alias = target;",
    "export function unused() { return 0; }",
    "export function callbackHost(cb) { cb(); }",
    "",
  ].join("\n"),
  "area/use.js": [
    "import { target, alias } from './api.js';",
    "function run(value) {",
    "  target(); target();",
    "  target(value);",
    "  alias();",
    "  const read = target;",
    "  return read;",
    "}",
    "",
  ].join("\n"),
  "area/bulk.js": [
    ...names.map((name) => `export function ${name}() { return 1; }`),
    "function driver() {",
    ...names.map((name) => `  ${name}();`),
    "}",
    "",
  ].join("\n"),
  "outside.js": [
    "function outside() {",
    ...names.map((name) => `  ${name}();`),
    "}",
    "",
  ].join("\n"),
  "repeated.js": "target();\n".repeat(18),
  "orphan.js": Array.from(
    { length: 85 },
    (_, index) => `function orphan${index}() { return ${index}; }\n`,
  ).join(""),
  "long.js": (repo) =>
    [
      "function longHost() {",
      `  target('${repo}:${"payload\t🙂".repeat(1900)}:SOURCE_END');`,
      "}",
      "",
    ].join("\n"),
  "target.test.js": "function testHost() {\n  target();\n}\n",
  "unavailable.js": "function unavailable() {\n  target();\n}\n",
  "nested.js":
    "function outer() {\n  target();\n  function inner() {\n    target();\n  }\n}\n",
  "types.ts": "type Target = typeof target;\n",
  "library.js": [
    "function libraryHost(spec) {",
    "  spec.childForFieldName('name');",
    "  spec.childForFieldName('alias');",
    "}",
    "",
  ].join("\n"),
  "library-other.js": "other.childForFieldName('field');\n",
  "cycle-a.js": "import './cycle-b.js';\n",
  "cycle-b.js": "import './cycle-a.js';\n",
  ...Object.fromEntries(neighborFiles.map((file) => [file, "target();\n"])),
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => [
      `area/hot${index}.js`,
      `export function hot${index}() { return ${index}; }\n`,
    ]),
  ),
};

export function fixtureSources(repo: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(sourceTemplates).map(([file, source]) => [
      file,
      typeof source === "string" ? source : source(repo),
    ]),
  );
}
