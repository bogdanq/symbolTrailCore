import { Blocks } from "@/shared/components/blocks";
import { Crumbs } from "@/shared/components/crumbs";
import { HideTest } from "@/shared/components/hide-test";
import { Input } from "@/shared/components/input";
import { useDebouncedInput } from "@/shared/hooks/use-debounced-input";
import { cn } from "@/shared/utils/cn";

import type { RepoBody } from "../types/page";
import { RepoCanvasView } from "./repo-canvas";
import { RepoDrawers } from "./repo-drawers";
import { RepoFileTable } from "./repo-file-table";
import { ViewBar } from "./view-bar";

export function RepoLayout({
  className,
  body,
}: {
  className?: string;
  body: RepoBody;
}) {
  const prefixInput = useDebouncedInput(body.prefix, body.onPrefix);

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col gap-3 overflow-auto p-3",
        className,
      )}
    >
      <Crumbs items={body.crumbs} />
      <ViewBar view={body.view} onView={body.onView} />
      <Blocks>
        <Input
          placeholder="Поиск..."
          className="max-w-sm"
          label="префикс"
          value={prefixInput.value}
          onValueChange={prefixInput.onValueChange}
        />
        <HideTest hidden={body.hideTest} onHidden={body.onHideTest} />

        {body.label ? (
          <span className="text-[13px] text-gray-500">{body.label}</span>
        ) : null}
      </Blocks>
      <RepoCanvasView canvas={body.canvas} />
      <RepoFileTable
        world={body.world}
        href={body.deadHref}
        table={body.table}
      />

      <RepoDrawers
        file={body.fileDrawer}
        symbol={body.symbolDrawer}
        directory={body.directoryDrawer}
        feedback={body.drawerFeedback}
      />
    </div>
  );
}
