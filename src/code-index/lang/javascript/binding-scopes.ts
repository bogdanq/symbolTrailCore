/** Синтаксические области локальных имён; не входят в постоянную модель фактов. */
export type BindingRange = { start: number; end: number };

export type BindingSpace = "value" | "type" | "both";

export type BindingVisibility = BindingRange & {
  space: BindingSpace;
  /** Прямой элемент деструктуризации результата вызова или его возможного алиаса. */
  destructured?: true;
  /** Индекс факта вызова в этом файле, пока его цель ещё не разрешена. */
  initializerCall?: number;
};

export type BindingScope = BindingVisibility & {
  name: string;
  symbol?: string;
};

export type BindingScopes = {
  bindings: BindingScope[];
  /** Type-факты из typeof ищут имя в пространстве значений. */
  valueTypes: number[];
};
