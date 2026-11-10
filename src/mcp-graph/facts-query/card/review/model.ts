/** old — индекс отстаёт от рабочего дерева; new — content_hash совпал со снимком. */
export type Side = "old" | "new";

/** Строка ханка: old — сторона индекса, new — рабочее дерево. У `+` old — точка вставки. */
export type DiffLine = {
  sign: "+" | "-" | " ";
  old: number;
  new: number;
  text: string;
};

export type Hunk = {
  lines: DiffLine[];
};
