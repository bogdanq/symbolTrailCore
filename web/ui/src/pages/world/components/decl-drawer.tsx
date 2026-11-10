import { Drawer } from "@/shared/components/drawer";
import { QueryError } from "@/shared/components/query-error";
import { ScreenSkeleton } from "@/shared/components/screen-state";
import { SymbolBody } from "@/shared/components/symbol-body";

import type { DeclDrawer } from "../types/decl";

export function DeclDrawerView({ drawer }: { drawer: DeclDrawer | null }) {
  return (
    <Drawer model={drawer}>
      {(drawer) =>
        drawer.status === "pending" ? (
          <ScreenSkeleton />
        ) : drawer.status === "error" ? (
          <QueryError error={drawer.error} onRetry={drawer.onRetry} />
        ) : (
          <SymbolBody
            world={drawer.world}
            decl={drawer.decl}
            fanIn={drawer.fanIn}
            fanOut={drawer.fanOut}
            dead={drawer.dead}
            source={drawer.source}
            sourcePending={drawer.sourcePending}
            sourceNote={drawer.sourceNote}
          />
        )
      }
    </Drawer>
  );
}
