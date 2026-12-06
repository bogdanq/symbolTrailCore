import { Popover } from "@base-ui/react/popover";
import { useCallback, useState } from "react";
import { fetchWorldCounts } from "@/api/worlds/client";
import type { RepoCount } from "@/api/worlds/types";
import { surface } from "@/shared/constants/surface";
import { useSlicePage } from "@/shared/hooks/use-slice-page";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";
import { overflowMode } from "@/shared/utils/overflow";
import { Pager } from "./pager";
import { QueryError } from "./query-error";
import { ScreenSkeleton } from "./screen-state";

type OverflowListProps = {
  className?: string;
  world: string;
  kind: "files" | "cycles";
  hidden: boolean;
  summary: string;
  repositories: number;
};

export function OverflowList(props: OverflowListProps) {
  const [open, setOpen] = useState(false);

  const onOpenChange = useCallback((next: boolean) => setOpen(next), []);

  const mode = overflowMode(props.repositories);

  if (mode === "empty") return null;

  if (mode === "inline") return <OverflowPage {...props} />;

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger
        openOnHover
        delay={200}
        closeDelay={200}
        className={cn(
          "group inline-flex items-center gap-1 rounded-md border-0 bg-transparent p-0 text-[13px] text-gray-500 hover:text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 data-[state=open]:text-blue-700",
          props.className,
        )}
      >
        {props.summary}
        <ChevronIcon />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="start"
          sideOffset={4}
          className="z-50"
        >
          <Popover.Popup
            className={cn(
              surface.popup,
              "max-h-64 w-[min(40rem,calc(100vw-2rem))] overflow-auto p-2",
            )}
          >
            <Popover.Title className="sr-only">{props.summary}</Popover.Title>
            {open ? <OverflowPage {...props} /> : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function OverflowPage({ world, kind, hidden, className }: OverflowListProps) {
  const model = useSlicePage<RepoCount>(
    ["slices", "world-counts", world, kind, String(hidden)],
    (page, size) =>
      fetchWorldCounts(
        world,
        kind,
        hidden,
        page,
        size,
      ),
  );

  if (model.status === "pending") return <ScreenSkeleton />;

  if (model.status === "error")
    return <QueryError error={model.error} onRetry={model.onRetry} />;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex flex-wrap gap-1.5">
        {model.items.map((item) => (
          <span key={item.repo} className={surface.badge}>
            {item.repo}: {formatNumber(item.count)}
          </span>
        ))}
      </div>
      {(model.total ?? 0) > model.pageSize ? (
        <Pager {...model} total={model.total ?? 0} />
      ) : null}
    </div>
  );
}

function ChevronIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={cn(
        "size-3.5 shrink-0 transition-transform duration-150",
        "group-aria-expanded:rotate-180",
      )}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path
        d="M4 6.5 8 10.5 12 6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
