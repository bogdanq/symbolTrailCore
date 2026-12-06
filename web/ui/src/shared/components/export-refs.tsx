import { Toggle } from "@base-ui/react/toggle";
import { Button } from "@base-ui/react/button";
import { Link } from "react-router-dom";
import type { ExportRef } from "@/api/exports/types";
import type {
  ExportRefsState,
  ExportPageState,
} from "@/shared/hooks/export-refs";
import { fileHref } from "@/shared/utils/address";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";
import { Pager } from "./pager";
import { QueryError } from "./query-error";
import { ScreenSkeleton } from "./screen-state";

type ExportRefsProps = {
  className?: string;
  model: ExportRefsState;
  world: string;
  onOpenRef?: (reference: ExportRef) => void;
};

export function ExportRefs({
  className,
  model,
  world,
  onOpenRef,
}: ExportRefsProps) {
  const { names, refs, selected, onSelect, repo } = model;

  return (
    <section
      aria-label="экспорты файла"
      className={cn(
        "flex flex-col gap-2 border-t border-gray-200 pt-3",
        className,
      )}
    >
      <p className="text-[13px] text-gray-500">
        то, что экспортирует этот файл ({formatNumber(names.total)})
      </p>

      {names.status === "pending" ? (
        <ScreenSkeleton />
      ) : names.status === "error" ? (
        <QueryError error={names.error} onRetry={names.onRetry} />
      ) : (
        <>
          {names.total === 0 ? (
            <p className="text-[13px] text-gray-500">нет</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {names.items.map((item) => {
                const open = item.name === selected;

                return (
                  <Toggle
                    key={item.name}
                    pressed={open}
                    title={`${item.file}:${item.line}`}
                    className={cn(
                      "rounded-md px-1.5 py-0.5 text-[13px] text-blue-600",
                      "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
                      "data-[pressed]:bg-blue-50 data-[pressed]:text-blue-700",
                      open && "bg-blue-50 text-blue-700",
                    )}
                    onPressedChange={(next) => {
                      if (next !== open) onSelect(item.name);
                    }}
                  >
                    {item.name}
                  </Toggle>
                );
              })}
            </div>
          )}

          {(names.total ?? 0) > names.pageSize ? (
            <Pager {...names} total={names.total ?? 0} />
          ) : null}
        </>
      )}

      {selected !== null ? (
        <section
          aria-label="использования экспорта"
          className="flex flex-col gap-1 border-t border-gray-200 pt-2"
        >
          <p className="text-[13px] text-gray-500">
            все места использования {selected} ({formatNumber(refs.total)})
          </p>
          <RefList
            world={world}
            repo={repo}
            model={refs}
            onOpenRef={onOpenRef}
          />
        </section>
      ) : null}
    </section>
  );
}

function RefList({
  world,
  repo,
  model,
  onOpenRef,
}: {
  world: string;
  repo: string;
  model: ExportPageState<ExportRef>;
  onOpenRef?: (reference: ExportRef) => void;
}) {
  if (model.status === "pending") return <ScreenSkeleton />;

  if (model.status === "error")
    return <QueryError error={model.error} onRetry={model.onRetry} />;

  if (model.total === 0)
    return <p className="text-[13px] text-gray-500">нет</p>;

  return (
    <>
      <ul className="flex max-h-48 flex-col overflow-auto">
        {model.items.map((item) => {
          const href = `${fileHref(
            world,
            item.repo,
            item.file,
          )}?line=${item.line}`;

          return (
            <li
              key={`${item.repo}\0${item.file}\0${item.line}\0${item.role}`}
              className="flex flex-wrap items-baseline gap-x-2"
            >
              {item.repo !== repo ? (
                <span className="text-[13px] text-gray-500">{item.repo}</span>
              ) : null}

              {onOpenRef ? (
                <Button
                  type="button"
                  className={cn(
                    "break-all text-left text-[13px] text-blue-600",
                    "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
                  )}
                  onClick={() => onOpenRef(item)}
                >
                  {item.file}:{item.line}
                </Button>
              ) : (
                <Link
                  to={href}
                  className={cn(
                    "break-all text-[13px] text-blue-600",
                    "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
                  )}
                >
                  {item.file}:{item.line}
                </Link>
              )}
              <span className="text-[13px] text-gray-500">{item.role}</span>
            </li>
          );
        })}
      </ul>

      {(model.total ?? 0) > model.pageSize ? (
        <Pager {...model} total={model.total ?? 0} />
      ) : null}
    </>
  );
}
