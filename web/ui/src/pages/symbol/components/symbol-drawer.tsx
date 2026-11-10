import { Link } from "react-router-dom";

import { Drawer } from "@/shared/components/drawer";
import type { DrawerFeedback } from "@/shared/types/drawer";

import type { SymbolPageBody } from "../types/page";

export function SymbolDrawer({
  drawer,
  feedback,
}: {
  drawer: SymbolPageBody["drawer"];
  feedback?: DrawerFeedback | null;
}) {
  return (
    <Drawer model={drawer} feedback={feedback}>
      {(drawer) => (
        <div className="flex flex-col gap-2">
          <p className="break-all text-[13px] text-gray-900">
            {drawer.row.file}
          </p>
          <p className="text-[13px] text-gray-900">{drawer.row.line}</p>
          <p className="text-[13px] text-gray-900">{drawer.row.role}</p>
          <p className="text-[13px] text-gray-900">{drawer.row.depth}</p>
          <Link to={drawer.href} className="text-[13px] text-blue-600">
            подробнее о символе
          </Link>
        </div>
      )}
    </Drawer>
  );
}
