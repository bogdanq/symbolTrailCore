import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import prettier from "prettier";
import estree from "prettier/plugins/estree";

const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

const CONTROL_STATEMENTS = new Set([
  "IfStatement",
  "ForStatement",
  "ForOfStatement",
  "ForInStatement",
  "WhileStatement",
  "DoWhileStatement",
  "SwitchStatement",
  "TryStatement",
]);

const FUNCTION_NODES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ClassDeclaration",
  "MethodDefinition",
  "TSDeclareFunction",
]);

const IGNORED_AST_KEYS = new Set([
  "loc",
  "range",
  "start",
  "end",
  "comments",
  "tokens",
  "leadingComments",
  "trailingComments",
  "innerComments",
  "extra",
]);

function forceArgumentGroup(document) {
  let found = false;

  function visit(value) {
    if (found || value === null || typeof value !== "object") {
      return value;
    }

    if (Array.isArray(value)) {
      return [...value].reverse().map(visit).reverse();
    }

    if (
      value.type === "group" &&
      Array.isArray(value.contents) &&
      value.contents[0] === "(" &&
      value.contents.at(-1) === ")"
    ) {
      found = true;
      const expanded = value.expandedStates?.at(-1) ?? value;

      const contents =
        expanded.type === "group"
          ? expanded.contents
          : expanded === value
            ? value.contents
            : expanded;

      return { ...value, contents, break: true, expandedStates: undefined };
    }

    if ("contents" in value) {
      return { ...value, contents: visit(value.contents) };
    }

    return value;
  }

  return visit(document);
}

const argumentPlugin = {
  printers: {
    estree: {
      ...estree.printers.estree,
      print(...args) {
        const document = estree.printers.estree.print(...args);
        const node = args[0].node;

        const call =
          node.type === "CallExpression" || node.type === "NewExpression";

        return call && node.arguments.length >= 3
          ? forceArgumentGroup(document)
          : document;
      },
    },
  },
};

function declarationOf(node) {
  return node.type === "ExportNamedDeclaration" ||
    node.type === "ExportDefaultDeclaration"
    ? (node.declaration ?? node)
    : node;
}

function isFunctionBlock(node) {
  const declaration = declarationOf(node);

  if (FUNCTION_NODES.has(declaration.type)) {
    return true;
  }

  if (declaration.type !== "VariableDeclaration") {
    return false;
  }

  return declaration.declarations.some(({ init }) => {
    return (
      init !== null &&
      (FUNCTION_NODES.has(init.type) ||
        (init.type === "CallExpression" &&
          init.arguments.some((arg) => FUNCTION_NODES.has(arg.type))))
    );
  });
}

function isTypeBlock(node) {
  return ["TSTypeAliasDeclaration", "TSInterfaceDeclaration"].includes(
    declarationOf(node).type,
  );
}

function separateBlocks(source, ast) {
  const lines = source.split("\n");
  const blankAfter = new Set();
  const replacements = [];

  function separate(left, right) {
    const line = left.loc.end.line - 1;

    if (
      right.loc.start.line > left.loc.end.line &&
      lines[line + 1]?.trim() !== ""
    ) {
      blankAfter.add(line);
    }
  }

  function visit(node) {
    if (node === null || typeof node !== "object") {
      return;
    }

    if (Array.isArray(node)) {
      node.forEach(visit);

      return;
    }

    const statements =
      node.type === "Program" ||
      node.type === "BlockStatement" ||
      node.type === "ClassBody"
        ? node.body
        : node.type === "SwitchCase"
          ? node.consequent
          : null;

    if (Array.isArray(statements)) {
      for (let index = 1; index < statements.length; index += 1) {
        const previous = statements[index - 1];
        const current = statements[index];

        const imports =
          previous.type === "ImportDeclaration" &&
          current.type === "ImportDeclaration";

        const multiline =
          previous.loc.start.line < previous.loc.end.line ||
          current.loc.start.line < current.loc.end.line;

        if (
          !imports &&
          (previous.type === "ImportDeclaration" ||
            CONTROL_STATEMENTS.has(previous.type) ||
            CONTROL_STATEMENTS.has(current.type) ||
            current.type === "ReturnStatement" ||
            isFunctionBlock(previous) ||
            isFunctionBlock(current) ||
            isTypeBlock(previous) !== isTypeBlock(current) ||
            multiline)
        ) {
          separate(previous, current);
        }
      }
    }

    if (node.type === "JSXElement" || node.type === "JSXFragment") {
      const children = node.children.filter(
        (child) => child.type !== "JSXText" || child.value.trim() !== "",
      );

      const conditional = (child) =>
        child.type === "JSXExpressionContainer" &&
        ["ConditionalExpression", "LogicalExpression"].includes(
          child.expression.type,
        );

      for (let index = 1; index < children.length; index += 1) {
        if (conditional(children[index - 1]) && conditional(children[index])) {
          separate(children[index - 1], children[index]);
        }
      }
    }

    if (node.type === "IfStatement" && node.alternate !== null) {
      replaceClause(
        node,
        node.consequent.range[1],
        node.alternate.range[0],
        "else",
      );
    }

    if (node.type === "TryStatement") {
      if (node.handler !== null) {
        replaceClause(
          node,
          node.block.range[1],
          node.handler.range[0],
          "",
        );
      }

      if (node.finalizer !== null) {
        replaceClause(
          node,
          (node.handler ?? node.block).range[1],
          node.finalizer.range[0],
          "finally",
        );
      }
    }

    for (const [key, value] of Object.entries(node)) {
      if (!IGNORED_AST_KEYS.has(key)) {
        visit(value);
      }
    }
  }

  function replaceClause(node, start, end, keyword) {
    const between = source.slice(start, end);

    const expected =
      keyword === "" ? /^\s*$/ : new RegExp(`^\\s*${keyword}\\s*$`);

    if (!expected.test(between)) {
      return;
    }

    const indentation = lines[node.loc.start.line - 1].match(/^\s*/)[0];

    replacements.push({
      start,
      end,
      value: `\n\n${indentation}${keyword === "" ? "" : `${keyword} `}`,
    });
  }

  visit(ast);
  const lineStarts = [];
  let offset = 0;

  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }

  for (const line of blankAfter) {
    const position = lineStarts[line + 1];
    replacements.push({ start: position, end: position, value: "\n" });
  }

  replacements.sort((left, right) => right.start - left.start);
  let result = source;

  for (const replacement of replacements) {
    result =
      result.slice(0, replacement.start) +
      replacement.value +
      result.slice(replacement.end);
  }

  return result;
}

function jsxText(value) {
  const lines = value.replace(/\t/g, " ").split(/\r\n|\n|\r/);
  let lastNonempty = 0;

  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].trim() !== "") {
      lastNonempty = index;
    }
  }

  return lines
    .map((line, index) => {
      let text = index === 0 ? line : line.replace(/^ +/, "");
      text = index === lines.length - 1 ? text : text.replace(/ +$/, "");

      return text === "" ? "" : text + (index === lastNonempty ? "" : " ");
    })
    .join("");
}

function semanticAst(value) {
  if (Array.isArray(value)) {
    return value
      .filter((node) => node?.type !== "JSXText" || jsxText(node.value) !== "")
      .map(semanticAst);
  }

  if (value === null || typeof value !== "object") {
    return value;
  }

  if (value.type === "JSXText") {
    return { type: "JSXText", value: jsxText(value.value) };
  }

  const entries = Object.entries(value).filter(([key]) => {
    return (
      !IGNORED_AST_KEYS.has(key) &&
      !key.startsWith("__") &&
      !(key === "raw" && value.type === "Literal")
    );
  });

  return Object.fromEntries(
    entries.map(([key, item]) => [key, semanticAst(item)]),
  );
}

async function formatSource(source, file) {
  const config = await prettier.resolveConfig(file);

  const options = {
    ...config,
    parser: "typescript",
    printWidth: 80,
    plugins: [argumentPlugin],
  };

  const before = await prettier.__debug.parse(source, options);
  const formatted = await prettier.format(source, options);
  const parsed = await prettier.__debug.parse(formatted, options);
  const result = separateBlocks(formatted, parsed.ast);
  const after = await prettier.__debug.parse(result, options);

  if (
    JSON.stringify(semanticAst(before.ast)) !==
    JSON.stringify(semanticAst(after.ast))
  ) {
    throw new Error(`Форматирование меняет AST: ${file}`);
  }

  return result;
}

function changedFiles() {
  const tracked = execFileSync(
    "git",
    ["diff", "HEAD", "--name-only", "-z"],
    { encoding: "utf8" },
  );

  const untracked = execFileSync(
    "git",
    ["ls-files", "--others", "--exclude-standard", "-z"],
    { encoding: "utf8" },
  );

  return [
    ...new Set([...tracked.split("\0"), ...untracked.split("\0")]),
  ].filter((file) => SOURCE_FILE.test(file));
}

async function main() {
  const args = process.argv.slice(2);
  const exclusions = [];
  const requested = [];
  let write = false;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];

    if (argument === "--write") {
      write = true;
    }

    else if (argument === "--exclude") {
      const prefix = args[++index];

      if (prefix === undefined || prefix.startsWith("--")) {
        throw new Error("После --exclude нужен префикс пути");
      }

      exclusions.push(prefix);
    }

    else if (argument !== "--check") {
      if (argument.startsWith("--")) {
        throw new Error(`Неизвестный аргумент: ${argument}`);
      }

      requested.push(argument);
    }
  }

  const files = (requested.length === 0 ? changedFiles() : requested).filter(
    (file) => {
      return (
        SOURCE_FILE.test(file) &&
        !exclusions.some((prefix) => file.startsWith(prefix))
      );
    },
  );

  const plans = [];

  for (const file of files) {
    let source;

    try {
      source = await readFile(file, "utf8");
    }

    catch (error) {
      if (error.code === "ENOENT") {
        continue;
      }

      throw error;
    }

    const formatted = await formatSource(source, path.resolve(file));

    if (formatted !== source) {
      plans.push({ file, source, formatted });
    }
  }

  if (write) {
    for (const plan of plans) {
      if ((await readFile(plan.file, "utf8")) !== plan.source) {
        throw new Error(`Файл изменился во время проверки: ${plan.file}`);
      }

      await writeFile(plan.file, plan.formatted);
    }
  }

  else {
    for (const plan of plans) {
      const before = plan.source.split("\n");
      const after = plan.formatted.split("\n");
      const line = before.findIndex((text, index) => text !== after[index]) + 1;

      process.stdout.write(
        `${plan.file}:${line}: нарушены правила оформления\n`,
      );
    }
  }

  process.stdout.write(
    `Проверено файлов: ${files.length}; ${write ? "исправлено" : "с нарушениями"}: ${plans.length}\n`,
  );

  process.exitCode = !write && plans.length > 0 ? 1 : 0;
}

await main();
