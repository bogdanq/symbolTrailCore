import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type UIEvent,
} from "react";

import type { TableSort } from "@/shared/types/table";
import { compareValues } from "@/shared/utils/compare";

import type { DeclTableProps } from "../types/table";
import { COLUMNS } from "../utils/decl-columns";
import { declNodeId } from "../utils/decls";

const ROW_HEIGHT = 36;
const OVERSCAN = 8;

export function useDeclTable({
  rows,
  selected,
  total,
  page = 0,
  sort: sortProp,
  onSort,
}: DeclTableProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLTableSectionElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(ROW_HEIGHT);

  const [localSort, setLocalSort] = useState<TableSort>({
    id: "symbol",
    dir: "asc",
  });

  const remote = total !== undefined;

  const sort = remote
    ? (sortProp ?? { id: "symbol", dir: "asc" as const })
    : localSort;

  const sorted = useMemo(() => {
    if (remote) {
      return rows;
    }

    const column = COLUMNS.find((item) => item.id === localSort.id);

    if (column === undefined) {
      return rows;
    }

    const copy = [...rows];

    copy.sort((left, right) => {
      const cmp = compareValues(
        column.sortValue(left),
        column.sortValue(right),
      );

      return localSort.dir === "asc" ? cmp : -cmp;
    });

    return copy;
  }, [remote, rows, localSort]);

  const bodyHeight = Math.max(0, height - headerHeight);
  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const count = Math.ceil(bodyHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const visible = sorted.slice(start, start + count);
  const padTop = start * ROW_HEIGHT;

  const padBottom = Math.max(
    0,
    (sorted.length - start - visible.length) * ROW_HEIGHT,
  );

  useEffect(() => {
    const scroller = scrollerRef.current;

    if (scroller === null) {
      return;
    }

    const measure = (): void => {
      setHeight(scroller.clientHeight);
      setHeaderHeight(headerRef.current?.offsetHeight ?? ROW_HEIGHT);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);

    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!remote) {
      return;
    }

    const scroller = scrollerRef.current;

    if (scroller === null) {
      return;
    }

    scroller.scrollTop = 0;
    setScrollTop(0);
  }, [remote, page, sort.id, sort.dir]);

  useEffect(() => {
    if (selected === null) {
      return;
    }

    const index = sorted.findIndex(
      (row) =>
        declNodeId(
          row.repo,
          row.file,
          row.symbol,
        ) === selected,
    );

    if (index < 0) {
      return;
    }

    const scroller = scrollerRef.current;

    if (scroller === null || scroller.clientHeight === 0) {
      return;
    }

    const top = index * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT;
    const header = headerRef.current?.offsetHeight ?? headerHeight;
    const viewTop = scroller.scrollTop;
    const viewBottom = viewTop + scroller.clientHeight - header;

    if (top < viewTop) {
      scroller.scrollTop = top;

      return;
    }

    if (bottom > viewBottom) {
      scroller.scrollTop = Math.max(
        0,
        bottom - (scroller.clientHeight - header),
      );
    }
  }, [selected, sorted, headerHeight]);

  const toggleSort = useCallback(
    (id: string) => {
      const next: TableSort =
        sort.id === id
          ? { id, dir: sort.dir === "asc" ? "desc" : "asc" }
          : { id, dir: "asc" };

      if (remote) {
        onSort?.(next);

        return;
      }

      setLocalSort(next);
      const scroller = scrollerRef.current;

      if (scroller !== null) {
        scroller.scrollTop = 0;
      }

      setScrollTop(0);
    },
    [sort, remote, onSort],
  );

  const onScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop);
  }, []);

  return {
    scrollerRef,
    headerRef,
    sort,
    toggleSort,
    onScroll,
    visible,
    padTop,
    padBottom,
  };
}
