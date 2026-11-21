import { Drawer as BaseDrawer } from "@base-ui/react/drawer";
import { useCallback, useState, type ReactNode } from "react";

import { cn } from "@/shared/utils/cn";
import type { DrawerFeedback } from "@/shared/types/drawer";
import { QueryError } from "./query-error";
import { ScreenEmpty, ScreenSkeleton } from "./screen-state";

type DrawerModel = { title: string; onClose: () => void };

export type DrawerProps<T extends DrawerModel> = {
  model: T | null;
  feedback?: DrawerFeedback | null;
  className?: string;
  children: (model: T) => ReactNode;
};

export function Drawer<T extends DrawerModel>({
  model,
  feedback = null,
  className,
  children,
}: DrawerProps<T>) {
  const [retained, setRetained] = useState({ model, feedback });
  const open = model !== null || feedback !== null;

  if (open && (model !== retained.model || feedback !== retained.feedback)) {
    setRetained({ model, feedback });
  }

  const displayed = open ? { model, feedback } : retained;
  const header = displayed.model ?? displayed.feedback;
  const onClose = model?.onClose ?? feedback?.onClose;

  const onOpenChange = useCallback(
    (next: boolean) => {
      if (!next) onClose?.();
    },
    [onClose],
  );

  const onOpenChangeComplete = useCallback((open: boolean) => {
    if (!open) setRetained({ model: null, feedback: null });
  }, []);

  if (header === null) return null;

  return (
    <BaseDrawer.Root
      open={open}
      swipeDirection="right"
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <BaseDrawer.Portal>
        <BaseDrawer.Backdrop
          className={cn(
            "fixed inset-0 z-40 bg-gray-900/20 transition-opacity duration-200 ease-out",
            "data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none",
          )}
        />
        <BaseDrawer.Viewport className="fixed inset-0 z-50 flex justify-end overflow-hidden">
          <BaseDrawer.Popup
            className={cn(
              "flex h-full w-[32rem] max-w-full flex-col overflow-hidden",
              "border border-gray-200 bg-white text-[13px] shadow-md outline-none",
              "[transform:translateX(var(--drawer-swipe-movement-x,0px))] transition-transform duration-200 ease-out",
              "data-starting-style:[transform:translateX(100%)] data-ending-style:[transform:translateX(100%)]",
              "data-swiping:duration-0 motion-reduce:transition-none",
              className,
            )}
          >
            <div
              className={cn(
                "flex items-center justify-between gap-2",
                "border-b border-gray-200 px-3 py-2",
              )}
            >
              <BaseDrawer.Title className="min-w-0 truncate text-[13px] font-medium text-gray-900">
                {header.title}
              </BaseDrawer.Title>
              <BaseDrawer.Close
                className={cn(
                  "rounded-md px-2 py-1 text-[13px] text-blue-600",
                  "hover:bg-gray-50",
                  "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
                )}
              >
                назад
              </BaseDrawer.Close>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
              {displayed.model !== null ? children(displayed.model) : null}

              {displayed.model === null &&
              displayed.feedback?.status === "pending" ? (
                <ScreenSkeleton />
              ) : null}

              {displayed.model === null &&
              displayed.feedback?.status === "error" ? (
                <QueryError
                  error={displayed.feedback.error}
                  onRetry={displayed.feedback.onRetry}
                />
              ) : null}

              {displayed.model === null &&
              displayed.feedback?.status === "empty" ? (
                <ScreenEmpty text="узел не найден" />
              ) : null}
            </div>
          </BaseDrawer.Popup>
        </BaseDrawer.Viewport>
      </BaseDrawer.Portal>
    </BaseDrawer.Root>
  );
}
