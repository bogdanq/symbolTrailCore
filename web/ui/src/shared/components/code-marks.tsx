import { Popover } from "@base-ui/react/popover";
import type { ChainRow } from "@/api/chain/types";
import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import { FactCard } from "./fact-card";

export type CodeMark = {
  line: number;
  tone: "decl" | "call";
  row: ChainRow;
  href?: string;
};

export type LineMarks = {
  tone: "decl" | "call";
  items: CodeMark[];
};

export type MarkHandle = ReturnType<
  typeof Popover.createHandle<readonly CodeMark[]>
>;

export const EMPTY_MARKS: readonly CodeMark[] = [];

export function MarkPopover({ handle }: { handle: MarkHandle }) {
  return (
    <Popover.Root handle={handle}>
      {({ payload }) => (
        <Popover.Portal>
          <Popover.Positioner
            side="right"
            align="start"
            sideOffset={8}
            className="z-50"
          >
            <Popover.Popup
              initialFocus={(openType) => openType === "keyboard"}
              finalFocus={(closeType) => closeType === "keyboard"}
              className={cn(
                surface.popup,
                "w-[min(40rem,calc(100vw-2rem))] p-3 text-[13px] outline-none",
              )}
            >
              {payload !== undefined && payload.length > 0 ? (
                <MarkFacts marks={payload} />
              ) : null}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      )}
    </Popover.Root>
  );
}

export function marksByLine(
  marks: readonly CodeMark[],
): Map<number, LineMarks> {
  const byLine = new Map<number, LineMarks>();

  for (const mark of marks) {
    const current = byLine.get(mark.line);

    if (current === undefined) {
      byLine.set(mark.line, { tone: mark.tone, items: [mark] });

      continue;
    }

    const tone = mark.tone === "decl" ? "decl" : current.tone;

    byLine.set(mark.line, {
      tone,
      items: [...current.items, mark],
    });
  }

  return byLine;
}

export function stripeLabel(items: readonly CodeMark[]): string {
  return items.map((item) => item.row.name).join(", ");
}

function MarkFacts({ marks }: { marks: readonly CodeMark[] }) {
  return (
    <div className="flex max-h-80 flex-col gap-2 overflow-auto">
      <Popover.Title className="sr-only">{stripeLabel(marks)}</Popover.Title>
      {marks.map((mark, index) => {
        return (
          <FactCard
            key={`${mark.line}\0${mark.row.symbol}\0${index}`}
            row={mark.row}
            href={mark.href}
          />
        );
      })}
    </div>
  );
}
