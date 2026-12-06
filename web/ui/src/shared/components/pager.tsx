import { Button } from "@base-ui/react/button";

import { surface } from "@/shared/constants/surface";
import { usePager } from "@/shared/hooks/use-pager";
import type { PagerModel } from "@/shared/types/table";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";

type PagerProps = PagerModel & {
  className?: string;
};

export function Pager({ className, ...props }: PagerProps) {
  const pager = usePager(props);

  return (
    <div className={cn("flex items-center justify-end gap-2", className)}>
      <Button
        type="button"
        className={cn(surface.control, "px-2 py-1")}
        disabled={pager.current === 0}
        onClick={pager.onPrevious}
      >
        назад
      </Button>
      <span className="text-[13px] text-gray-500">
        {formatNumber(pager.current + 1)} / {formatNumber(pager.pageCount)}
      </span>
      <Button
        type="button"
        className={cn(surface.control, "px-2 py-1")}
        disabled={pager.current >= pager.pageCount - 1}
        onClick={pager.onNext}
      >
        дальше
      </Button>
    </div>
  );
}
