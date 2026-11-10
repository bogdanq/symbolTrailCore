import { Button } from "@base-ui/react/button";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { cn } from "@/shared/utils/cn";

import { useLineJump } from "../hooks/use-line-jump";
import { useEdgeNames } from "../hooks/use-edge-names";
import type { EdgeCardModel } from "../types/edges";
import { edgeKindLabel } from "../utils/view";

export function EdgeCard({
  fileHref: href,
  fileLabel,
  kind,
  line,
  lineHref,
  namesSource,
  onLine,
}: {
  fileHref: string;
  fileLabel: string;
  kind: string;
  line: number | undefined;
  lineHref?: string;
  namesSource: EdgeCardModel["namesSource"];
  onLine?: (line: number) => void;
}) {
  const { names, onMore, hasMore, pending, error } = useEdgeNames(namesSource);

  return (
    <li className="flex flex-col gap-1 border-b border-gray-200 px-3 py-2 last:border-b-0">
      <Jump href={href} className="break-all">
        {fileLabel}
      </Jump>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-[13px] text-gray-500">{edgeKindLabel(kind)}</span>
        {line !== undefined ? (
          <LineJump line={line} href={lineHref} onLine={onLine} />
        ) : null}
      </div>
      {names.map((item) => {
        const separate = item.line !== undefined && item.line !== line;

        return (
          <div
            key={item.key}
            className="flex flex-wrap items-baseline gap-x-2 gap-y-1"
          >
            {separate && item.line !== undefined ? (
              <LineJump line={item.line} href={item.lineHref} onLine={onLine} />
            ) : null}
            <NameJump href={item.nameHref} label={item.label} />
          </div>
        );
      })}
      {error ? (
        <p role="alert" className="text-[13px] text-red-700">
          {error.message}
        </p>
      ) : null}

      {hasMore ? (
        <Button
          type="button"
          className="self-start rounded-md border border-gray-200 bg-white px-2 py-1 text-[13px] text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-50"
          disabled={pending}
          onClick={onMore}
        >
          {pending ? "загрузка…" : error ? "повторить" : "показать ещё"}
        </Button>
      ) : null}
    </li>
  );
}

function LineJump({
  line,
  href,
  onLine,
}: {
  line: number;
  href?: string;
  onLine?: (line: number) => void;
}) {
  return (
    <Jump
      href={onLine ? undefined : href}
      line={line}
      onLine={onLine}
      className="inline-flex items-baseline gap-1"
    >
      <span className="text-gray-500">строка</span>
      {line}
    </Jump>
  );
}

function NameJump({ href, label }: { href: string | null; label: string }) {
  const body = (
    <>
      <span className="text-gray-500">имя</span>
      {label}
    </>
  );

  if (!href) {
    return (
      <span className="inline-flex items-baseline gap-1 text-[13px] text-gray-900">
        {body}
      </span>
    );
  }

  return (
    <Jump href={href} className="inline-flex items-baseline gap-1">
      {body}
    </Jump>
  );
}

function Jump({
  href,
  line,
  onLine,
  className,
  children,
}: {
  href?: string;
  line?: number;
  onLine?: (line: number) => void;
  className?: string;
  children: ReactNode;
}) {
  const onClick = useLineJump(line, onLine);

  const look = cn(
    "text-[13px] text-blue-600",
    "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
    className,
  );

  if (href) {
    return (
      <Link to={href} className={look}>
        {children}
      </Link>
    );
  }

  if (onLine && line !== undefined) {
    return (
      <Button type="button" className={look} onClick={onClick}>
        {children}
      </Button>
    );
  }

  return <span className="text-[13px] text-gray-900">{children}</span>;
}
