import {
  createElement,
  PrismLight as SyntaxHighlighter,
  type SyntaxHighlighterProps,
} from "react-syntax-highlighter";
import javascript from "react-syntax-highlighter/dist/esm/languages/prism/javascript";
import jsx from "react-syntax-highlighter/dist/esm/languages/prism/jsx";
import tsx from "react-syntax-highlighter/dist/esm/languages/prism/tsx";
import typescript from "react-syntax-highlighter/dist/esm/languages/prism/typescript";
import oneLight from "react-syntax-highlighter/dist/esm/styles/prism/one-light";

SyntaxHighlighter.registerLanguage("javascript", javascript);
SyntaxHighlighter.registerLanguage("jsx", jsx);
SyntaxHighlighter.registerLanguage("tsx", tsx);
SyntaxHighlighter.registerLanguage("typescript", typescript);

export { oneLight, SyntaxHighlighter };

type HighlightRows = Parameters<
  NonNullable<SyntaxHighlighterProps["renderer"]>
>[0]["rows"];

type HighlightNode = HighlightRows[number];

type SourceLine = {
  line: number;
  text: string;
};

type TextRange = {
  start: number;
  end: number;
};

const LANGUAGE_BY_EXT = new Map([
  ["js", "javascript"],
  ["jsx", "jsx"],
  ["mjs", "javascript"],
  ["cjs", "javascript"],
  ["ts", "typescript"],
  ["tsx", "tsx"],
  ["mts", "typescript"],
  ["cts", "typescript"],
]);

export const preStyle = {
  margin: 0,
  padding: "2px 0",
  background: "#fff",
  fontSize: "13px",
  overflow: "visible",
  width: "max-content",
  minWidth: "100%",
};

export const lineNumberStyle = {
  minWidth: "2.25rem",
  paddingRight: "0.75rem",
  color: "#6b7280",
  textAlign: "right" as const,
};

const markStyle = {
  backgroundColor: "#ffff00",
  color: "#111827",
  borderRadius: "2px",
  padding: "0 1px",
  fontWeight: 500,
};

export function sourceRows(code: string): SourceLine[] {
  if (code.length === 0) {
    return [{ line: 1, text: "" }];
  }

  const parts = code.split("\n");

  return parts.map((text, index) => {
    return {
      line: index + 1,
      text,
    };
  });
}

export function languageFromPath(path: string): string | undefined {
  const name = path.split("/").pop() ?? path;
  const dot = name.lastIndexOf(".");

  if (dot < 0) {
    return undefined;
  }

  const ext = name.slice(dot + 1).toLowerCase();

  return LANGUAGE_BY_EXT.get(ext);
}

export function lineDomId(path: string, lineNumber: number): string {
  const safe = path.replace(/[^a-zA-Z0-9]+/g, "-");

  return `line-${safe}-${lineNumber}`;
}

export function termPattern(terms: readonly string[]): RegExp | null {
  const needles = terms
    .map((term) => term.trim())
    .filter((term) => term.length > 0);

  if (needles.length === 0) {
    return null;
  }

  return new RegExp(`(${needles.map(escapeRegExp).join("|")})`, "gi");
}

export function renderMarked(
  props: Parameters<NonNullable<SyntaxHighlighterProps["renderer"]>>[0],
  pattern: RegExp | null,
  range: TextRange | null,
) {
  return props.rows.map((row, index) => {
    return createElement({
      node: markNode(
        row,
        pattern,
        range,
        0,
      ).node,
      stylesheet: props.stylesheet,
      useInlineStyles: props.useInlineStyles,
      key: `code-segment-${index}`,
    });
  });
}

function markNode(
  node: HighlightNode,
  pattern: RegExp | null,
  range: TextRange | null,
  offset: number,
): { node: HighlightNode; offset: number } {
  if (isLineNumber(node) || !node.children) {
    return { node, offset };
  }

  const marked = markChildren(
    node.children,
    pattern,
    range,
    offset,
  );

  return {
    node: {
      ...node,
      children: marked.children,
    },
    offset: marked.offset,
  };
}

function markChildren(
  children: HighlightNode[],
  pattern: RegExp | null,
  range: TextRange | null,
  offset: number,
): { children: HighlightNode[]; offset: number } {
  const next: HighlightNode[] = [];
  let cursor = offset;

  for (const child of children) {
    if (isLineNumber(child)) {
      next.push(child);

      continue;
    }

    if (child.type === "text" && typeof child.value === "string") {
      next.push(
        ...cutText(
          child.value,
          cursor,
          range,
          pattern,
        ),
      );

      cursor += child.value.length;

      continue;
    }

    const marked = markNode(
      child,
      pattern,
      range,
      cursor,
    );

    next.push(marked.node);
    cursor = marked.offset;
  }

  return { children: next, offset: cursor };
}

function cutText(
  value: string,
  offset: number,
  range: TextRange | null,
  pattern: RegExp | null,
): HighlightNode[] {
  const pieces = rangePieces(
    value,
    offset,
    range,
  );

  const nodes: HighlightNode[] = [];

  for (const piece of pieces) {
    const plain: HighlightNode = { type: "text", value: piece.text };
    const inner = pattern ? splitText(piece.text, pattern) : [plain];

    if (!piece.marked) {
      nodes.push(...inner);

      continue;
    }

    nodes.push({
      type: "element",
      tagName: "mark",
      properties: {
        className: ["opened"],
        style: markStyle,
      },
      children: inner,
    });
  }

  return nodes;
}

function rangePieces(
  value: string,
  offset: number,
  range: TextRange | null,
): { text: string; marked: boolean }[] {
  if (!range) {
    return [{ text: value, marked: false }];
  }

  const from = Math.max(0, range.start - offset);
  const to = Math.min(value.length, range.end - offset);

  if (from >= to) {
    return [{ text: value, marked: false }];
  }

  const pieces: { text: string; marked: boolean }[] = [];

  if (from > 0) {
    pieces.push({ text: value.slice(0, from), marked: false });
  }

  pieces.push({ text: value.slice(from, to), marked: true });

  if (to < value.length) {
    pieces.push({ text: value.slice(to), marked: false });
  }

  return pieces;
}

function isLineNumber(node: HighlightNode): boolean {
  const className = node.properties?.className;

  if (!className) {
    return false;
  }

  return className.includes("linenumber");
}

function splitText(value: string, pattern: RegExp): HighlightNode[] {
  const expression = new RegExp(pattern.source, pattern.flags);
  const nodes: HighlightNode[] = [];
  let last = 0;

  for (const match of value.matchAll(expression)) {
    const index = match.index;

    if (index > last) {
      nodes.push({
        type: "text",
        value: value.slice(last, index),
      });
    }

    nodes.push({
      type: "element",
      tagName: "mark",
      properties: {
        className: [
          "search-hit",
          "rounded-sm",
          "bg-blue-100",
          "px-0.5",
          "font-medium",
          "text-blue-900",
        ],
      },
      children: [
        {
          type: "text",
          value: match[0],
        },
      ],
    });

    last = index + match[0].length;
  }

  if (last === 0) {
    return [
      {
        type: "text",
        value,
      },
    ];
  }

  if (last < value.length) {
    nodes.push({
      type: "text",
      value: value.slice(last),
    });
  }

  return nodes;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
