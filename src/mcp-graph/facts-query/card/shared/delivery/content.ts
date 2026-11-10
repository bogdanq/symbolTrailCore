/** Полный текст доставки и неделимые команды перехода в его конце. */
import {
  deliveryPosition,
  indexDeliveryPositions,
  newlineBefore,
  type DeliveryPositions,
} from "./position-index.ts";

type CommandRange = { start: number; end: number };

export type DeliveryContent = {
  text: string;
  commands: readonly CommandRange[];
  positions: DeliveryPositions;
};

/** Адресные хвосты открываются только после полного текста текущей карточки. */
export function deliveryContent(
  text: string,
  tailLines: ReadonlySet<number>,
): DeliveryContent {
  if (!tailLines.size)
    return { text, commands: [], positions: indexDeliveryPositions(text) };

  const lines = text.split("\n");
  const body: string[] = [];
  const tails: string[] = [];

  for (const [index, line] of lines.entries()) {
    if (tailLines.has(index)) tails.push(line);

    else body.push(line);
  }

  let result = body.join("\n");
  const commands: CommandRange[] = [];

  for (const tail of tails) {
    if (result) result += "\n";

    const start = result.length;

    result += tail;
    commands.push({ start, end: result.length });
  }

  return { text: result, commands, positions: indexDeliveryPositions(result) };
}

function commandBefore(commands: readonly CommandRange[], end: number) {
  let low = 0;
  let high = commands.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if (commands[middle]!.start < end) low = middle + 1;

    else high = middle;
  }

  return commands[low - 1];
}

/** Предпочитаем целые строки; одна длинная строка продолжается по UTF-16 позиции. */
function deliveryBoundary(
  content: DeliveryContent,
  start: number,
  room: number,
): number {
  const { text, commands } = content;
  let end = Math.min(text.length, start + room);

  if (end === text.length) return end;

  const command = commandBefore(commands, end);

  if (command) {
    if (end < command.end) end = command.start;

    if (end === command.end) return end;
  }

  const newline = newlineBefore(content.positions, end);

  if (newline >= start) return newline + 1;

  const previous = text.charCodeAt(end - 1);
  const next = text.charCodeAt(end);

  if (
    previous >= 0xd800 &&
    previous <= 0xdbff &&
    next >= 0xdc00 &&
    next <= 0xdfff
  )
    end--;

  return end;
}

/** Подбор фрагмента с учётом заголовка и копируемого продолжения. */
export function deliverFragment(
  content: DeliveryContent,
  start: number,
  maxChars: number,
  page: (offset: number) => string,
): string {
  const { text } = content;
  const at = deliveryPosition(content.positions, start);

  const fragment = (end: number) => {
    const remaining = text.length - end;
    const summary = `delivery · total ${text.length} · start ${start} · shown ${end - start} · remaining ${remaining} · ${remaining ? "partial" : "complete"} · ${at}`;
    const tail = remaining ? `\n${page(end)}` : "";

    return {
      length: summary.length + 1 + end - start + tail.length,
      render: () => `${summary}\n${text.slice(start, end)}${tail}`,
    };
  };

  const complete = fragment(text.length);

  if (complete.length <= maxChars) return complete.render();

  // Считаем размер без копирования полного текста при каждой оценке бюджета.
  const reserve = fragment(text.length - 1).length - (text.length - 1 - start);
  const room = Math.min(maxChars - reserve, text.length - 1 - start);

  let end = deliveryBoundary(
    content,
    start,
    Math.max(0, room),
  );

  while (end > start) {
    const result = fragment(end);

    if (result.length <= maxChars) return result.render();

    const next = deliveryBoundary(
      content,
      start,
      end - start - (result.length - maxChars),
    );

    if (next >= end) break;

    end = next;
  }

  return "response-too-large: continuation and delivery metadata exceed the response budget; selection is not complete";
}
