import { useCallback } from "react";

import type { PagerModel } from "@/shared/types/table";
import { pageCountOf } from "@/shared/utils/pagination";

export function usePager({ page, pageSize, total, onPage }: PagerModel) {
  const pageCount = pageCountOf(total, pageSize);
  const current = Math.min(pageCount - 1, Math.max(0, page));

  const onPrevious = useCallback(() => {
    onPage(Math.max(0, current - 1));
  }, [current, onPage]);

  const onNext = useCallback(() => {
    onPage(Math.min(pageCount - 1, current + 1));
  }, [current, pageCount, onPage]);

  return { current, pageCount, onPrevious, onNext };
}
