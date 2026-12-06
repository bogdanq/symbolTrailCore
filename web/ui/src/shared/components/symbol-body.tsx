import { Link } from "react-router-dom";
import type { ChainRow } from "@/api/chain/types";
import type { SourceSlice } from "@/api/source/types";
import { CodeSignature } from "@/shared/components/code-signature";
import { Field } from "@/shared/components/field";
import { SourcePane } from "@/shared/components/source-pane";
import { surface } from "@/shared/constants/surface";
import { symbolHref } from "@/shared/utils/address";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";
import { openedOnLine } from "@/shared/utils/opened";
import { windowLines } from "@/shared/utils/window";

type SymbolBodyProps = {
  className?: string;
  world: string;
  decl: ChainRow;
  fanIn: number;
  fanOut: number;
  dead: boolean;
  source: SourceSlice | undefined;
  sourcePending: boolean;
  sourceNote: string;
  sourceLine?: number;
  sourceName?: string;
};

export function SymbolBody({
  className,
  world,
  decl,
  fanIn,
  fanOut,
  dead,
  source,
  sourcePending,
  sourceNote,
  sourceLine = decl.line,
  sourceName = decl.name,
}: SymbolBodyProps) {
  const text = source
    ? (windowLines(source).find((row) => row.line === sourceLine)?.text ?? "")
    : "";

  const opened = openedOnLine(text, sourceName);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {dead ? (
        <span
          className={cn(
            "inline-flex w-fit items-center rounded-md border px-2 py-0.5",
            "border-red-200 bg-red-50 text-[13px] font-medium text-red-700",
          )}
        >
          dead
        </span>
      ) : null}

      <dl className="flex flex-col gap-1">
        <Field label="имя" value={decl.name} />
        <Field label="репозиторий" value={decl.repo} />
        <Field label="файл" value={decl.file} mono />
        <Field label="строка" value={String(sourceLine)} />
        <Field label="тип" value={decl.declKind ?? "—"} />

        <Field
          label="Кто вызывает"
          value={formatNumber(fanIn)}
          title="сколько зовут"
        />
        <Field
          label="Кого вызывает"
          value={formatNumber(fanOut)}
          title="сколько зовёт сам"
        />
      </dl>
      <CodeSignature signature={decl.signature} path={decl.file} />
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to={symbolHref(
            world,
            decl.repo,
            decl.file,
            decl.symbol,
            sourceLine,
          )}
          className={cn(surface.control, "px-2 py-1")}
        >
          подробнее о символе
        </Link>
      </div>
      <SourcePane
        source={source}
        pending={sourcePending}
        note={sourceNote}
        path={decl.file}
        activeLine={sourceLine}
        column={opened?.column}
        span={opened?.span}
      />
    </div>
  );
}
