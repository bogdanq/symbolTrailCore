import type { PageIssue } from "@/shared/types/page";
import { cn } from "@/shared/utils/cn";

import { QueryError } from "./query-error";
import { NotFound, ScreenEmpty, ScreenSkeleton } from "./screen-state";

type PageStateProps = {
  className?: string;
  issue: PageIssue;
};

export function PageState({ className, issue }: PageStateProps) {
  const look = cn("p-3", className);

  switch (issue.status) {
    case "empty":
      return <ScreenEmpty className={look} text="пусто" />;

    case "broken":
      return (
        <p className={cn(look, "text-[13px] text-gray-900")}>{issue.message}</p>
      );

    case "missing":
      return <NotFound className={look} />;

    case "pending":
      return <ScreenSkeleton className={look} />;

    case "error":
      return (
        <QueryError
          className={look}
          error={issue.error}
          onRetry={issue.onRetry}
        />
      );
  }
}
