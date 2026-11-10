import type { SourceSlice } from "@/api/source/types";
import { CodeBlock } from "@/shared/components/code-block";
import { cn } from "@/shared/utils/cn";
import { windowLines } from "@/shared/utils/window";

type SourcePaneProps = {
  className?: string;
  source: SourceSlice | undefined;
  pending: boolean;
  note: string;
  path: string;
  activeLine?: number;
  column?: number;
  span?: number;
};

export function SourcePane({
  className,
  source,
  pending,
  note,
  path,
  activeLine = 0,
  column = 0,
  span = 0,
}: SourcePaneProps) {
  if (source) {
    return (
      <div
        className={cn(
          "overflow-auto rounded-md border border-gray-200",
          className,
        )}
      >
        <CodeBlock
          lines={windowLines(source)}
          path={path}
          activeLine={activeLine}
          column={column}
          span={span}
        />
      </div>
    );
  }

  if (pending) {
    return <p className={cn("text-[13px] text-gray-500", className)}>…</p>;
  }

  if (note !== "") {
    return <p className={cn("text-[13px] text-gray-900", className)}>{note}</p>;
  }

  return null;
}
