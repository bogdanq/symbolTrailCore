import { Button } from "@base-ui/react/button";
import { Toolbar } from "@base-ui/react/toolbar";
import { Tooltip } from "@base-ui/react/tooltip";
import { useCallback, useId, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import { findHref } from "@/shared/utils/find-href";

const itemClass = cn(
  "flex w-full items-center gap-2 rounded-md border border-transparent px-3 py-1.5",
  "text-left text-[13px] font-medium text-gray-700 outline-none",
  "transition-colors duration-150",
  "hover:border-gray-200 hover:bg-gray-50",
  "focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20",
  "aria-[current=page]:border-blue-200 aria-[current=page]:bg-blue-50",
  "aria-[current=page]:text-blue-700",
);

type SideMenuProps = {
  className?: string;
};

export function SideMenu({ className }: SideMenuProps) {
  const [collapsed, setCollapsed] = useState(false);
  const menuId = useId();
  const documentationId = useId();
  const { pathname } = useLocation();
  const inWorlds = pathname === "/" || pathname.startsWith("/w/");
  const inFind = pathname === "/find" || pathname.startsWith("/find/");
  const toggleLabel = collapsed ? "Развернуть меню" : "Свернуть меню";

  const linkClass = cn(
    itemClass,
    "h-9",
    collapsed && "justify-center px-0",
  );

  const onToggle = useCallback(() => {
    setCollapsed((previous) => !previous);
  }, []);

  return (
    <aside
      aria-label="Главное меню"
      className={cn(
        "flex shrink-0 flex-col gap-2 border-r border-gray-200 bg-white px-2 py-2",
        "transition-[width] duration-200 ease-out motion-reduce:transition-none",
        collapsed ? "w-14" : "w-52",
        className,
      )}
    >
      <div className="flex h-9 items-center justify-between">
        <span
          className={cn(
            "flex min-w-0 items-center gap-2 pl-1",
            collapsed && "sr-only",
          )}
        >
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-blue-100 bg-blue-50 text-blue-600">
            <BrandIcon />
          </span>
          <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.04em] text-gray-900">
            Symbol<span className="text-blue-600">Trail</span>
          </span>
        </span>
        <Button
          type="button"
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-expanded={!collapsed}
          aria-controls={menuId}
          className={cn(
            surface.control,
            "inline-flex size-9 shrink-0 items-center justify-center p-0",
            collapsed && "w-full",
          )}
          onClick={onToggle}
        >
          <MenuToggleIcon collapsed={collapsed} />
        </Button>
      </div>
      <Toolbar.Root
        id={menuId}
        orientation="vertical"
        aria-label="Меню"
        className="flex flex-col gap-1"
      >
        <Toolbar.Link
          className={linkClass}
          title={collapsed ? "Индексы" : undefined}
          aria-current={inWorlds ? "page" : undefined}
          render={<Link to="/" />}
        >
          <IndexesIcon />
          <span className={collapsed ? "sr-only" : undefined}>Индексы</span>
        </Toolbar.Link>
        <Toolbar.Link
          className={linkClass}
          title={collapsed ? "Поиск" : undefined}
          aria-current={inFind ? "page" : undefined}
          render={<Link to={findHref(pathname)} />}
        >
          <SearchIcon />
          <span className={collapsed ? "sr-only" : undefined}>Поиск</span>
        </Toolbar.Link>
      </Toolbar.Root>
      <nav aria-label="Репозитории и папки" className="min-h-0 flex-1" />
      <div
        role="group"
        aria-label="Ссылки проекта"
        className={cn(
          "flex items-center gap-1 border-t border-gray-200 pt-2",
          collapsed && "flex-col",
        )}
      >
        <Button
          type="button"
          aria-label="GitHub"
          title="GitHub"
          className={cn(
            surface.control,
            "inline-flex size-8 items-center justify-center border-transparent p-0 text-gray-500",
          )}
        >
          <GitHubIcon />
        </Button>
        <Tooltip.Root>
          <Tooltip.Trigger
            delay={0}
            render={
              <a
                href="https://bogdanq.github.io/symbolTrail/"
                target="_blank"
                rel="noopener noreferrer"
              />
            }
            aria-label="Документация"
            aria-describedby={documentationId}
            className={cn(
              surface.control,
              "inline-flex size-8 items-center justify-center border-transparent p-0 text-gray-500",
            )}
          >
            <WebsiteIcon />
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Positioner side="right" sideOffset={6} className="z-50">
              <Tooltip.Popup
                id={documentationId}
                role="tooltip"
                className="rounded-md border border-gray-200 bg-white px-2 py-1 text-[13px] text-gray-900 shadow-sm"
              >
                Документация
              </Tooltip.Popup>
            </Tooltip.Positioner>
          </Tooltip.Portal>
        </Tooltip.Root>
      </div>
    </aside>
  );
}

function BrandIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="m6 17 5-11 7 9" strokeLinecap="round" strokeLinejoin="round" />
      <g className="fill-blue-50">
        <circle cx="6" cy="17" r="2.5" />
        <circle cx="11" cy="6" r="2.5" />
        <circle cx="18" cy="15" r="2.5" />
      </g>
    </svg>
  );
}

function MenuToggleIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <rect x="3" y="3.5" width="14" height="13" rx="1.5" />
      <path d="M7.5 3.5v13" />
      <path
        d={collapsed ? "m10.5 7 3 3-3 3" : "m13.5 7-3 3 3 3"}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IndexesIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M4 4.5h12" strokeLinecap="round" />
      <path d="M4 10h12" strokeLinecap="round" />
      <path d="M4 15.5h8" strokeLinecap="round" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <circle cx="8.5" cy="8.5" r="5.25" />
      <path d="M12.6 12.6 17 17" strokeLinecap="round" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-4 shrink-0"
      fill="currentColor"
    >
      <path d="M12 .75a11.25 11.25 0 0 0-3.56 21.92c.56.1.77-.24.77-.54v-2.1c-3.13.68-3.79-1.33-3.79-1.33-.51-1.3-1.25-1.65-1.25-1.65-1.02-.7.08-.69.08-.69 1.13.08 1.72 1.16 1.72 1.16 1 1.72 2.63 1.22 3.27.93.1-.73.39-1.22.71-1.5-2.5-.28-5.13-1.25-5.13-5.56 0-1.23.44-2.23 1.16-3.02-.12-.28-.5-1.43.11-2.98 0 0 .95-.3 3.1 1.15a10.8 10.8 0 0 1 5.64 0c2.15-1.46 3.1-1.15 3.1-1.15.61 1.55.23 2.7.11 2.98.72.79 1.16 1.79 1.16 3.02 0 4.32-2.63 5.28-5.14 5.56.4.35.76 1.03.76 2.08v3.1c0 .3.2.65.77.54A11.25 11.25 0 0 0 12 .75Z" />
    </svg>
  );
}

function WebsiteIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <circle cx="10" cy="10" r="7" />
      <ellipse cx="10" cy="10" rx="3" ry="7" />
      <path d="M3 10h14" />
    </svg>
  );
}
