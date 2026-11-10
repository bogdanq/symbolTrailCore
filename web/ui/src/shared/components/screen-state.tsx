import { Button } from "@base-ui/react/button";
import { Link } from "react-router-dom";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";

type ScreenSkeletonProps = {
  className?: string;
};

type ScreenErrorProps = {
  className?: string;
  message: string;
  onRetry: () => void;
};

type ScreenEmptyProps = {
  className?: string;
  text: string;
};

type NotFoundProps = {
  className?: string;
};

export function ScreenSkeleton({ className }: ScreenSkeletonProps) {
  return (
    <div
      className={cn("flex flex-col gap-3", className)}
      aria-busy="true"
      aria-label="загрузка"
    >
      <div className={cn(surface.panel, "h-64 animate-pulse bg-gray-50")} />
      <div className={cn(surface.panel, "flex flex-col gap-2 p-3")}>
        <div className="h-3 w-1/3 animate-pulse rounded-md bg-gray-100" />
        <div className="h-3 w-full animate-pulse rounded-md bg-gray-100" />
        <div className="h-3 w-5/6 animate-pulse rounded-md bg-gray-100" />
      </div>
    </div>
  );
}

export function ScreenError({ className, message, onRetry }: ScreenErrorProps) {
  return (
    <div className={cn("flex flex-col items-start gap-2", className)}>
      <p className="text-[13px] text-gray-900">{message}</p>
      <Button
        type="button"
        className={cn(
          "rounded-md bg-blue-600 px-3 py-1.5 text-[13px] font-medium text-white",
          "hover:bg-blue-700",
          "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
        )}
        onClick={onRetry}
      >
        повторить
      </Button>
    </div>
  );
}

export function ScreenEmpty({ className, text }: ScreenEmptyProps) {
  return <p className={cn("text-[13px] text-gray-500", className)}>{text}</p>;
}

export function NotFound({ className }: NotFoundProps) {
  return (
    <div className={cn("flex flex-col items-start gap-2", className)}>
      <p className="text-[13px] text-gray-900">не найдено</p>
      <Link
        to="/"
        className={cn(
          "rounded-md text-[13px] text-blue-600",
          "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
        )}
      >
        индексы
      </Link>
    </div>
  );
}
