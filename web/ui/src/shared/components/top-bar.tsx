import { Toolbar } from "@base-ui/react/toolbar";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import { findHref } from "@/shared/utils/find-href";

import { useCrumbItems, type CrumbKind } from "./crumbs";

type TopBarProps = {
  className?: string;
  worldName: string;
  hideSearch?: boolean;
};

export function TopBar({ className, hideSearch = false }: TopBarProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const crumbs = useCrumbItems();

  const showCrumbs = pathname !== "/" && pathname !== "/find" && crumbs.length > 0;

  return (
    <header
      className={cn(
        "sticky top-0 z-40 flex items-center gap-2",
        "border-b border-gray-200 bg-white px-3 py-2",
        className,
      )}
    >
      <nav
        aria-label="Путь назад"
        className={cn(
          "flex min-w-0 items-center overflow-x-auto",
          "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        )}
      >
        {showCrumbs
          ? crumbs.map((item, index) => {
              const last = index === crumbs.length - 1 && item.kind !== "folder";

              return (
                <span
                  key={`${item.to}\0${item.label}\0${index}`}
                  className="flex items-center"
                >
                  {index > 0 ? (
                    <span className="px-1 text-[13px] text-gray-400">/</span>
                  ) : null}
                  {last ? (
                    <span className="flex items-center gap-1 text-[13px] text-gray-900">
                      <CrumbMark kind={item.kind} />
                      {item.label}
                    </span>
                  ) : (
                    <Link
                      to={item.to}
                      className="flex items-center gap-1 text-[13px] text-blue-600"
                    >
                      <CrumbMark kind={item.kind} />
                      {item.label}
                    </Link>
                  )}
                </span>
              );
            })
          : null}
      </nav>
      {hideSearch ? (
        <div className="min-w-0 flex-1" />
      ) : (
        <Toolbar.Root aria-label="Полоса" className="min-w-0 flex-1">
          <Toolbar.Button
            className={cn(surface.input, "text-left text-gray-400")}
            onClick={() => navigate(findHref(pathname))}
          >
            Поиск
          </Toolbar.Button>
        </Toolbar.Root>
      )}
    </header>
  );
}

function CrumbMark({ kind }: { kind?: CrumbKind }) {
  if (kind === "repo") {
    return <RepoMark />;
  }

  if (kind === "folder") {
    return <FolderMark />;
  }

  if (kind === "file") {
    return <FileMark />;
  }

  if (kind === "code") {
    return <CodeMark />;
  }

  return null;
}

function RepoMark() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M8 3.5h8.5V13H8z" strokeLinejoin="round" />
      <path d="M3.5 7.5h8.5V17h-8.5z" strokeLinejoin="round" />
    </svg>
  );
}

function FolderMark() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M3 6.5h5.2L9.5 5H17v9.5H3z" strokeLinejoin="round" />
    </svg>
  );
}

function CodeMark() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M7.5 6.5 4.5 10l3 3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12.5 6.5 15.5 10l-3 3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FileMark() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M6 3.5h5.2L15 7.2V16.5H6z" strokeLinejoin="round" />
      <path d="M11 3.5V7.2H15" strokeLinejoin="round" />
    </svg>
  );
}
