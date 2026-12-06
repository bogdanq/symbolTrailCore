import { Separator } from "@base-ui/react/separator";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";

import type { SymbolPageBody } from "../types/page";
import { CHAIN_DEPTH } from "../utils/view";

export function SymbolSummary({ body }: { body: SymbolPageBody }) {
  return (
    <div
      className={cn(surface.panel, "flex shrink-0 flex-col gap-2 px-3 py-2")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="min-w-0 break-all text-[13px] font-medium text-gray-900">
          {body.decl.name}
        </h1>

        {body.decl.declKind ? (
          <span className={surface.badge}>{body.decl.declKind}</span>
        ) : null}

        <span className={surface.badge}>{body.decl.file}</span>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-gray-500">Кто вызывает</dt>
        <dd className="text-gray-900">{formatNumber(body.counts.fanIn)}</dd>
        <dt className="text-gray-500">Кого вызывает</dt>
        <dd className="text-gray-900">{formatNumber(body.counts.fanOut)}</dd>
        <dt className="text-gray-500">Вызовы из тестов</dt>
        <dd className="text-gray-900">{formatNumber(body.counts.testCalls)}</dd>
        <dt className="text-gray-500">Файлы с вызовами</dt>
        <dd className="text-gray-900">{formatNumber(body.counts.callers)}</dd>
        <dt className="text-gray-500">Вершины</dt>
        <dd className="text-gray-900">{formatNumber(body.graph.totalNodes)}</dd>
        <dt className="text-gray-500">Связи</dt>
        <dd className="text-gray-900">{formatNumber(body.graph.totalEdges)}</dd>
      </dl>

      <Separator orientation="horizontal" className="h-[1px] bg-gray-200" />

      <p className="text-[13px] text-gray-500">
        Глубина графа {CHAIN_DEPTH} шагов
      </p>
    </div>
  );
}
