import type { ReactNode } from "react";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";

import { SideMenu } from "./side-menu";
import { TopBar } from "./top-bar";

type AppShellProps = {
  className?: string;
  children: ReactNode;
  find: boolean;
  home: boolean;
  worldName: string;
};

export function AppShell({ className, children, find, home, worldName }: AppShellProps) {
  const showBar = !(home || find);

  return (
    <div className={cn(surface.page, "flex h-full min-h-0", className)}>
      <SideMenu />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {showBar ? <TopBar worldName={worldName} hideSearch={find} /> : null}
        <main className="flex min-h-0 flex-1 flex-col overflow-auto">{children}</main>
      </div>
    </div>
  );
}
