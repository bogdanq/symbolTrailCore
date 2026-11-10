/** Keep production database access centralized without changing web's imports. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import Parser from "tree-sitter";
import TypeScript from "tree-sitter-typescript";

const root = path.resolve("src");
const sqlite = path.join(root, "sqlite");
const mcp = path.join(root, "mcp-graph");

function sources(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      return ["test", "node_modules"].includes(entry.name) ? [] : sources(file);
    }

    return /\.[cm]?[jt]sx?$/.test(entry.name) &&
      !/\.(test|spec)\./.test(entry.name)
      ? [file]
      : [];
  });
}

function inside(file: string, directory: string): boolean {
  return file.startsWith(directory + path.sep);
}

it("keeps SQL execution in sqlite and imports its public facade elsewhere", () => {
  const parser = new Parser();
  const violations: string[] = [];

  for (const file of sources(root)) {
    parser.setLanguage(
      file.endsWith("tsx") ? TypeScript.tsx : TypeScript.typescript,
    );

    const tree = parser.parse(fs.readFileSync(file, "utf8"));
    const local = inside(file, sqlite);

    for (const node of tree.rootNode.descendantsOfType("call_expression")) {
      const callee = node.childForFieldName("function");
      const property = callee?.childForFieldName("property")?.text;
      const receiver = callee?.childForFieldName("object")?.text;

      // TaskStore.prepare prepares a directory, not a SQL statement.
      if (!local && property === "prepare" && receiver !== "this") {
        violations.push(
          `${path.relative(root, file)}:${node.startPosition.row + 1} prepare`,
        );
      }

      const args = node.childForFieldName("arguments");
      const first = args?.namedChildren[0]?.text.slice(1);

      if (
        !local &&
        property === "exec" &&
        first &&
        /^(BEGIN|COMMIT|ROLLBACK|CREATE|DELETE|UPDATE|INSERT|SELECT)\b/i.test(
          first,
        )
      ) {
        violations.push(
          `${path.relative(root, file)}:${node.startPosition.row + 1} exec SQL`,
        );
      }
    }

    for (const node of tree.rootNode.descendantsOfType([
      "import_statement",
      "export_statement",
    ])) {
      const specifier = node.childForFieldName("source")?.text.slice(1, -1);

      if (!specifier?.startsWith(".")) continue;

      const target = path
        .resolve(path.dirname(file), specifier)
        .replace(/\.[cm]?[jt]s$/, "");

      if (
        !local &&
        inside(target, sqlite) &&
        target !== path.join(sqlite, "store")
      ) {
        violations.push(
          `${path.relative(root, file)} imports private SQLite module ${specifier}`,
        );
      }

      if (local && inside(target, mcp)) {
        violations.push(
          `${path.relative(root, file)} depends on MCP ${specifier}`,
        );
      }
    }
  }

  assert.deepEqual(violations, []);
});
