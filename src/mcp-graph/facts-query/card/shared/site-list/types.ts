/** Контракт места карточки и правила его иерархического отображения. */
export type HoistKey = "parent" | "role" | "form";

export type SitePrint = {
  occurrence?: number;
  repo?: string;
  file: string;
  line?: number | string;
  column?: number;
  offset?: number;
  endLine?: number;
  role: string;
  name: string;
  parent?: string;
  /** Индексный родитель независимо от его отображаемой подписи. */
  parentKey?: string;
  /** Индексная область листа, включая скрытого в компактной выдаче родителя. */
  groupKey?: string;
  /** Индивидуальный диапазон вхождения, сохраняемый рядом с его координатой. */
  range?: string;
  form?: string;
  snippet?: string;
  source?: string;
  /** `@attr` / `likely imported`, если это не вошло в заголовок родителя. */
  mark?: string;
  /** Адрес объявления родителя для одиночного места и заголовка группы. */
  parentAt?: string;
  /** Хвост одного site: роль, имя, likely, родитель. Список его не переписывает. */
  single?: string;
  /** Полный счётчик файла, если на странице только срез. */
  fileCount?: number;
};

export type SitePrintSpec = {
  hoist: HoistKey[];
  /** Внешняя карточка уже печатает общую шапку снимка. */
  repoHeader?: boolean;
  /**
   * 0 — файл с края (`a.js 2 call`), снимок добавляет один пробел.
   * 1 — файл уже с отступом (` a.js`), снимок отступ не добавляет.
   */
  pad: 0 | 1;
  fileLine: (file: string, sites: SitePrint[]) => string;
  /** Один site файла. Строки без отступа снимка; `pad` дописывается здесь. */
  one?: (site: SitePrint) => string[];
  leaf: (
    site: SitePrint,
    up: ReadonlySet<HoistKey>,
    fileSites: SitePrint[],
  ) => string;
  mergeSnippet?: boolean;
  /** Одинаковые листья — список точных координат, включая выдачу без сниппетов. */
  collapseSame?: boolean;
};
