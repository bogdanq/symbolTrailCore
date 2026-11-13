import { Link } from "react-router-dom";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";

import type { WorldCardModel } from "../utils/worlds";

type WorldCardProps = {
  className?: string;
  world: WorldCardModel;
};

export function WorldCard({ className, world }: WorldCardProps) {
  return (
    <li
      className={cn(
        surface.panel,
        "flex min-w-0 flex-col gap-3 p-4 [overflow-wrap:anywhere]",
        className,
      )}
    >
      <h2 className="text-[13px] font-medium">
        <Link
          to={`/w/${encodeURIComponent(world.name)}`}
          className={cn(
            "rounded-md text-blue-600",
            "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
          )}
        >
          {world.name}
        </Link>
      </h2>
      <dl className="flex flex-col gap-1">
        <Fact label="путь" value={world.dbPath} mono />
        <Fact label="размер" value={world.sizeLabel} />
        {world.error ? (
          <p className="text-[13px] text-gray-900">{world.error}</p>
        ) : (
          <Fact label="дата" value={world.dateLabel ?? ""} />
        )}
      </dl>
    </li>
  );
}

function Fact({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex gap-2 text-[13px]">
      <dt className="w-14 shrink-0 text-gray-500">{label}</dt>
      <dd
        className={cn("min-w-0 break-all text-gray-900", mono && "font-mono")}
      >
        {value}
      </dd>
    </div>
  );
}
