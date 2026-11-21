import { Link } from "react-router-dom";
import { Drawer } from "@/shared/components/drawer";
import { ScreenEmpty } from "@/shared/components/screen-state";
import { SourcePane } from "@/shared/components/source-pane";
import { SymbolBody } from "@/shared/components/symbol-body";
import type { DrawerFeedback } from "@/shared/types/drawer";
import { fileHref } from "@/shared/utils/address";
import type { SearchUsageDrawer as UsageModel } from "../types/exports";

export function SearchUsageDrawer({
  model,
  feedback,
}: {
  model: UsageModel | null;
  feedback: DrawerFeedback | null;
}) {
  return (
    <Drawer model={model} feedback={feedback}>
      {(usage) =>
        usage.detail.decl ? (
          <SymbolBody
            world={usage.world}
            decl={usage.detail.decl}
            fanIn={usage.detail.fanIn}
            fanOut={usage.detail.fanOut}
            dead={usage.detail.dead}
            source={usage.source}
            sourcePending={usage.sourcePending}
            sourceNote={usage.sourceNote}
            sourceLine={usage.reference.line}
            sourceName={usage.exportName}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <ScreenEmpty text="символ для этого места не найден" />
            <Link
              className="text-[13px] text-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              to={`${fileHref(
                usage.world,
                usage.reference.repo,
                usage.reference.file,
              )}?line=${usage.reference.line}`}
            >
              открыть место использования
            </Link>
            <SourcePane
              source={usage.source}
              pending={usage.sourcePending}
              note={usage.sourceNote}
              path={usage.reference.file}
              activeLine={usage.reference.line}
            />
          </div>
        )
      }
    </Drawer>
  );
}
