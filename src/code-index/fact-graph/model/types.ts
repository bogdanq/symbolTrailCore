/** зона: общая форма синтаксических и обогащённых фактов файла */
/**
 * Роль факта. MCP `import` / `file` сюда не входят.
 * `decl` — объявление имени.
 * `call` — `foo()` / `new C()` / `<App />` (не intrinsic `div`).
 * `ref` — использование значения вне callee или семантическая ссылка ключа свойства.
 * Строка возвращённого динамического импорта — ссылка на значение модуля.
 * `type` — type-позиция: `x: Foo` / `as Foo` / `extends B`.
 */
export type FactRole = "decl" | "call" | "ref" | "type";

/**
 * Только у `role: "decl"`: чем объявлено.
 * `variable` — переменная, поле класса или свойство объекта и типа.
 * `object` — структурный контейнер анонимного объектного литерала.
 * `type` — `type` / `interface` / `enum`.
 * `type-parameter` — generic-параметр собственной типовой области.
 */
export type DeclKind =
  | "function"
  | "class"
  | "method"
  | "variable"
  | "parameter"
  | "type"
  | "type-parameter"
  | "object";

export type OriginSource =
  "local" | "import" | "typescript" | "signature" | "scip";

/** An indexed declaration is not a proof of the runtime path or value flow. */
export type OriginTarget =
  "declaration" | "binding" | "contract" | "unresolved";

type OriginResolution = { source: OriginSource; target: OriginTarget };

/** Точная привязка имени до перехода к импортированному или вызываемому значению. */
export type CallBinding = { file: string; symbol: string; repo?: string };

/** Известная индексная или внешняя цель; кандидат не является точным origin. */
export type TargetCandidate =
  | {
      kind: "indexed";
      file: string;
      symbol: string;
      repo?: string;
      target: Exclude<OriginTarget, "unresolved">;
    }
  | { kind: "library"; lib: NonNullable<Fact["lib"]> };

/**
 * Общая форма хранения и передачи; состояние задаёт стадия, а не наличие origin.
 * Raw: lang заполняет синтаксис, включая ref динамических импортов; overrides содержит имя-кандидат.
 * Enriched: fact-graph добавляет origin/originResolution/likely/lib.
 * TSC заменяет overrides на symbol базы или снимает.
 * Если сессия TSC недоступна, overrides может остаться кандидатом; это не подтверждённое ребро.
 * Неизвестная цель допустима; уже заданный origin.symbol сам по себе не доказывает свежесть.
 * Run отвечает за выбор фактов для пересчёта и пригодность seed после изменения зависимостей.
 */
export type Fact = {
  role: FactRole;
  name: string;
  /**
   * file-map id + "/" + (inClass ?? "") + "/" + (inFunction ?? "") + "/" + name + "/" + (declKind ?? role).
   * Два decl с этими пятью слотами — ещё "/" + span_start. Не absPath.
   */
  symbol: string;
  line: number;
  /** call / ref: точный диапазон имени, UTF-16, конец не включён. */
  name_start?: number;
  name_end?: number;
  /** ref ключа свойства: семантическая ссылка отдельно от использования значения. */
  referenceKind?: "property-key";
  /** Только call: диапазон выражения вызова, UTF-16, конец не включён. */
  call_start?: number;
  call_end?: number;
  declKind?: DeclKind;
  inFunction?: string;
  /** Класс или именованный тип; у вложенных членов типа — путь его свойств. */
  inClass?: string;
  /** L2: symbol of the enclosing decl (uses/depends). */
  parent?: string;
  /** call: идентификаторы слотов. `foo(a, 1, ...xs)` и `<Foo bar={a} n={1} {...xs} />` → `["a"]`. */
  args?: string[];
  /** Получатель обращения; у объявлений — this для членов экземпляра. */
  object?: string;
  isNew?: boolean;
  /** не ставит extractFacts; поток/CFA в этот слой не входит */
  guard?: string;
  /** не ставит extractFacts — `buildFactsMap` / `buildFactsMaps`. `repo` только если origin.file в другом снимке; никогда `"repo": null` */
  origin?: { file: string; symbol?: string; repo?: string };
  /** Только decl: символ функции, вызов которой инициализирует эту переменную. */
  initializedBy?: string;
  /** Только при инициализации вызовом функции из другого снимка. */
  initializedByRepo?: string;
  /** Локальный импорт для call/ref/type, переменная или параметр вызова, привязка прочитанной функции после деструктуризации. */
  binding?: CallBinding;
  /** Синтаксическое объявление локального имени ESM-импорта. */
  importBinding?: {
    source: string;
    importedName: string;
    typeOnly?: true;
  };
  /** Written by the resolving stage. Missing on legacy/unknown origins; never inferred on read. */
  originResolution?: OriginResolution;
  /**
   * Внешняя цель call/ref/type или объявления импорта. Ссылка на карточку.
   * `i` — индекс в списке карточек снимка. Необязательная подпись лежит там.
   * `origin.file` не заполняется.
   */
  lib?: { pkg: string; name: string; i?: number };
  /** Несколько известных целей или неполный результат; targets не доказывает runtime-переход. */
  targetCandidates?: {
    reason: "union" | "intersection" | "scip";
    complete: boolean;
    targets: TargetCandidate[];
  };
  likely?: "imported" | "this-class" | "any";
  /** header text of the function/class/method from source, body excluded (decl only) */
  signature?: string;
  /**
   * L3 decl only. 0-based offsets into the source string
   * (`tree-sitter` `startIndex` / `endIndex`), not line+col. Join to L2 by `symbol`.
   * `span_start` includes a preceding JSDoc (`function foo` starts at `/**`).
   * variable: `variable_declarator` (`const foo = 1` → `foo = 1`), not the identifier.
   */
  span_start?: number;
  span_end?: number;
  /** ref: assignment / update_expression to this ident → write; else read */
  access?: "read" | "write";
  /** ref/call внутри значения JSX-атрибута: имя атрибута (`bar={a}` → `bar`). */
  jsxAttr?: string;
  /**
   * method decl in a subclass (or `override`).
   * extract: имя-кандидат (`meth`); `buildFactsMap` tsc: symbolOf базы, иначе поле снимается.
   */
  overrides?: string;
};

export type FactsFile = { facts: Fact[] };
export type FactsMap = Record<string, FactsFile>;

/** Одна карточка на полную идентичность пакета, объявления и подписи внутри снимка. */
export type LibCard = {
  pkg: string;
  name: string;
  signature?: string;
  version?: string;
  /** Путь внутри пакета и цепочка владельцев объявления; не абсолютный путь. */
  symbol?: string;
};
