/** Лимиты карточек. Порог решает указатель или полный список и на карточку не печатается. */

const DEFAULTS = {
  /** Похожие объявления в метаданных context. */
  CONTEXT_SIMILAR: 6,
  /** У входящих связей обычного лимита нет; явная подмена оставлена для проверок страниц. */
  CONTEXT_INCOMING_LIST: Infinity,
  /** dead: первый обзор до 80 кандидатов или использований; page продолжает остаток. */
  DEAD_LIST: 80,
  /** Общая страница отношений context. */
  CONTEXT_LIST: 24,
  /** Страница исходящих вызовов. */
  CONTEXT_OUTGOING_LIST: 100,
  /** find по имени и обычный q. Выше — один next. */
  FIND_NAME: 40,
  /** find: issue, sha и q с todo / deprecated / issue. */
  FIND_LIST: 200,
  /** find: имён с ключевым словом под одной функцией, дальше остаётся функция. */
  FIND_ANON: 8,
  /** map: сколько строк секции в первом обзоре. */
  MAP_DOORS: 16,
  MAP_NEIGHBORS: 20,
  MAP_INSIDE: 150,
  MAP_HOTSPOT: 10,
} as const;

type CardLimit = keyof typeof DEFAULTS;

/** Загрузка мест карточки без страницы. */
export const CARD_ALL = Number.MAX_SAFE_INTEGER;

const overrides = new WeakMap<object, Partial<Record<CardLimit, number>>>();
const revisions = new WeakMap<object, number>();

/** Пересборка подготовленного текста после изменения лимитов этого источника. */
export function cardLimitsRevision(src: object): number {
  return revisions.get(src) ?? 0;
}

/** Лимит карточки для этого графа. Тест подменяет число через setCardLimits. */
export function limitOf(src: object, key: CardLimit): number {
  const value = overrides.get(src)?.[key];

  if (value != null) return value;

  return DEFAULTS[key];
}

/** Подмена лимита на одном QuerySource. Другие тесты это число не видят. */
export function setCardLimits(
  src: object,
  patch: Partial<Record<CardLimit, number>>,
): void {
  overrides.set(src, { ...overrides.get(src), ...patch });
  revisions.set(src, cardLimitsRevision(src) + 1);
}
