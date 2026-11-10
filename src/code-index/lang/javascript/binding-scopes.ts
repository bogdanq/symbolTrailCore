/** Синтаксические области локальных имён; не входят в постоянную модель фактов. */
export type BindingRange = { start: number; end: number };

export type BindingSpace = "value" | "type" | "both";

export type BindingVisibility = BindingRange & { space: BindingSpace };

export type BindingScope = BindingVisibility & {
  name: string;
  symbol?: string;
};

export type BindingScopes = {
  bindings: BindingScope[];
  /** Type-факты из typeof ищут имя в пространстве значений. */
  valueTypes: number[];
};
