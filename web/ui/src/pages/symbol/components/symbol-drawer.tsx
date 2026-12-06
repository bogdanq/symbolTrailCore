import { Drawer } from "@/shared/components/drawer";
import { SymbolBody } from "@/shared/components/symbol-body";
import type { SymbolDrawerModel } from "@/shared/hooks/use-symbol-drawer";
import type { DrawerFeedback } from "@/shared/types/drawer";

export function SymbolDrawer({
  drawer,
  feedback,
}: {
  drawer: SymbolDrawerModel | null;
  feedback?: DrawerFeedback | null;
}) {
  return (
    <Drawer model={drawer} feedback={feedback}>
      {(model) => <SymbolBody {...model} />}
    </Drawer>
  );
}
