import type { CanvasNode } from "./types";

export const DECL_TYPE_LABELS = {
  function: { prefix: "ƒ:", meaning: "функция" },
  class: { prefix: "C:", meaning: "класс" },
  method: { prefix: "ƒ:", meaning: "метод" },
  variable: { prefix: "x:", meaning: "переменная" },
  parameter: { prefix: "p:", meaning: "параметр" },
  type: { prefix: "T:", meaning: "тип" },
  "type-parameter": { prefix: "<T>:", meaning: "параметр типа" },
  object: { prefix: "{}:", meaning: "объект" },
} satisfies Record<
  NonNullable<CanvasNode["declKind"]>,
  { prefix: string; meaning: string }
>;
