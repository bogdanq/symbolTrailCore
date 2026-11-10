import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { Popover } from "@base-ui/react/popover";
import { PrismLight as SyntaxHighlighter } from "react-syntax-highlighter";
import javascript from "react-syntax-highlighter/dist/esm/languages/prism/javascript";
import typescript from "react-syntax-highlighter/dist/esm/languages/prism/typescript";
import oneLight from "react-syntax-highlighter/dist/esm/styles/prism/one-light";

import { cn } from "@/shared/utils/cn";

import {
  languageFromPath,
  lineDomId,
  lineNumberStyle,
  preStyle,
  renderMarked,
  sourceRows,
  termPattern,
} from "./code-highlight";
import {
  EMPTY_MARKS,
  MarkPopover,
  marksByLine,
  stripeLabel,
  type CodeMark,
  type LineMarks,
  type MarkHandle,
} from "./code-marks";

SyntaxHighlighter.registerLanguage("javascript", javascript);
SyntaxHighlighter.registerLanguage("typescript", typescript);

const EMPTY_TERMS: readonly string[] = [];

export type { CodeMark };

type CodeBlockProps = {
  className?: string;
  code?: string;
  lines?: readonly { line: number; text: string }[];
  path: string;
  activeLine?: number;
  column?: number;
  span?: number;
  onLine?: (line: number) => void;
  terms?: readonly string[];
  marks?: readonly CodeMark[];
};

export function CodeBlock({
  className,
  code = "",
  lines,
  path,
  activeLine = 0,
  column = 0,
  span = 0,
  onLine,
  terms = EMPTY_TERMS,
  marks = EMPTY_MARKS,
}: CodeBlockProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lineCallback = useRef(onLine);

  const pattern = useMemo(() => termPattern(terms), [terms]);

  const language = languageFromPath(path);

  const byLine = useMemo(() => marksByLine(marks), [marks]);

  const markHandle = useMemo(
    () => Popover.createHandle<readonly CodeMark[]>(),
    [],
  );

  useLayoutEffect(() => {
    lineCallback.current = onLine;
  }, [onLine]);

  const onRowLine = useCallback((line: number) => {
    lineCallback.current?.(line);
  }, []);

  useEffect(() => {
    if (activeLine <= 0) {
      return;
    }

    const line = rootRef.current?.querySelector(
      `#${lineDomId(path, activeLine)}`,
    );

    line?.scrollIntoView({ block: "center" });
  }, [activeLine, code, lines, path]);

  const rows = useMemo(() => lines ?? sourceRows(code), [lines, code]);

  return (
    <div ref={rootRef} className={cn("py-1 text-[13px]", className)}>
      {byLine.size > 0 ? <MarkPopover handle={markHandle} /> : null}

      <div className="w-max min-w-full">
        {rows.map((row) => (
          <HighlightedRow
            key={row.line}
            text={row.text}
            line={row.line}
            path={path}
            language={language}
            active={row.line === activeLine}
            column={row.line === activeLine ? column : 0}
            span={row.line === activeLine ? span : 0}
            group={byLine.get(row.line) ?? null}
            markHandle={markHandle}
            onLine={onLine === undefined ? undefined : onRowLine}
            pattern={pattern}
          />
        ))}
      </div>
    </div>
  );
}

const HighlightedRow = memo(function HighlightedRow({
  text,
  line,
  path,
  language,
  active,
  column,
  span,
  group,
  markHandle,
  onLine,
  pattern,
}: {
  text: string;
  line: number;
  path: string;
  language: string | undefined;
  active: boolean;
  column: number;
  span: number;
  group: LineMarks | null;
  markHandle: MarkHandle;
  onLine?: (line: number) => void;
  pattern: RegExp | null;
}) {
  const range =
    column > 0 && span > 0
      ? { start: column - 1, end: column - 1 + span }
      : null;

  function lineProps(lineNumber: number) {
    return {
      id: lineDomId(path, lineNumber),
      className: cn("code-line", active && "border-l border-blue-600"),
      onClick: () => {
        onLine?.(lineNumber);
      },
      style: {
        backgroundColor: active ? "#dbeafe" : undefined,
        cursor: onLine ? "pointer" : undefined,
      },
    };
  }

  return (
    <div className="relative">
      {group ? (
        <Popover.Trigger
          handle={markHandle}
          payload={group.items}
          openOnHover
          delay={200}
          closeDelay={100}
          aria-label={stripeLabel(group.items)}
          className={cn(
            "group absolute inset-y-0 left-0 z-20 w-2 min-w-0 border-0 bg-transparent p-0",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/20",
          )}
        >
          <span
            className={cn(
              "block h-full w-0.5 transition-[width] duration-150",
              "group-hover:w-full group-data-[popup-open]:w-full",
              group.tone === "decl" ? "bg-blue-600" : "bg-gray-400",
            )}
          />
        </Popover.Trigger>
      ) : null}
      <SyntaxHighlighter
        language={language}
        style={oneLight}
        showLineNumbers
        showInlineLineNumbers
        startingLineNumber={line}
        wrapLines
        lineNumberStyle={lineNumberStyle}
        customStyle={preStyle}
        lineProps={lineProps}
        renderer={
          pattern || range
            ? (props) => {
                return renderMarked(
                  props,
                  pattern,
                  range,
                );
              }
            : undefined
        }
      >
        {text.length > 0 ? text : " "}
      </SyntaxHighlighter>
    </div>
  );
});
