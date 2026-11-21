import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import type { DiffLine, Hunk, Side } from "./model.ts";

const DECL_NAME =
  /(?:function|class|const|let|var|def|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;

const DECL_PREFIX =
  /^(?:export\s+|default\s+|async\s+|static\s+|get\s+|set\s+)+/;

const OWNER_HEAD =
  /^(?:function|class|interface|type|enum|def)\s+([A-Za-z_$][\w$]*)/;

const EXPORT_VAR = /^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/;

/** Имя функции, класса, типа или экспорта на строке. Локаль и параметр — нет. */
function removedDeclName(text: string): string | undefined {
  const raw = text.trimStart();
  const head = raw.replace(DECL_PREFIX, "");
  const kw = OWNER_HEAD.exec(head);

  if (kw?.[1]) return kw[1];

  if (raw.startsWith("export")) return EXPORT_VAR.exec(head)?.[1];

  return undefined;
}

/** Строка объявляет имя: `function foo(`, `const foo =`, метод `foo(a) {`. */
function declaresName(text: string, name: string): boolean {
  for (const m of text.matchAll(DECL_NAME)) if (m[1] === name) return true;

  const head = text.trimStart().replace(DECL_PREFIX, "");

  return (
    head.startsWith(name) && head.slice(name.length).trimStart().startsWith("(")
  );
}

function lineAt(l: DiffLine, side: Side): number {
  return side === "new" ? l.new : l.old;
}

/** Текст строки ханка. `+` не существует на старой стороне, `-` — на новой. */
function hunkLineText(
  hunks: Hunk[],
  side: Side,
  line: number,
): string | undefined {
  for (const h of hunks) {
    for (const l of h.lines) {
      if (lineAt(l, side) !== line) continue;

      if (side === "old" && l.sign === "+") continue;

      if (side === "new" && l.sign === "-") continue;

      return l.text;
    }
  }

  return undefined;
}

/** Минус-строка объявляет имя, которого нет среди decl этого файла. */
export function removedDecls(
  hunks: Hunk[],
  decls: Fact[],
): { name: string; line: number }[] {
  const have = new Set(decls.map((d) => d.name));
  const out: { name: string; line: number }[] = [];
  const seen = new Set<string>();

  for (const h of hunks) {
    for (const l of h.lines) {
      if (l.sign !== "-") continue;

      const name = removedDeclName(l.text);

      if (!name || have.has(name) || seen.has(name)) continue;

      seen.add(name);
      out.push({ name, line: l.old });
    }
  }

  return out;
}

// Определяем, удалён ли decl в diff
export function isDeclDeleted(fact: Fact, hunks: Hunk[]): boolean {
  for (const h of hunks) {
    for (const l of h.lines) {
      if (l.sign !== "-") continue;

      if (l.old !== fact.line) continue;

      if (!declaresName(l.text, fact.name)) continue;

      // Строка объявления удалена — проверяем, нет ли её в плюс-стороне
      const hasNew = h.lines.some(
        (nl) =>
          nl.sign === "+" &&
          nl.new === l.new &&
          declaresName(nl.text, fact.name),
      );

      if (!hasNew) return true;
    }
  }

  return false;
}

/** Имя есть на плюс-строке и нет на минус-строке: дифф его ввёл. Номер строки decl не нужен. */
export function introducedName(fact: Fact, hunks: Hunk[]): boolean {
  let onPlus = false;
  let onMinus = false;

  for (const h of hunks) {
    for (const l of h.lines) {
      if (!declaresName(l.text, fact.name)) continue;

      if (l.sign === "+") onPlus = true;

      if (l.sign === "-") onMinus = true;
    }
  }

  return onPlus && !onMinus;
}

/**
 * Индекс на новой стороне, если строка decl объявляет его имя там и не объявляет на старой.
 * Иначе номер строки ещё от HEAD.
 */
export function declsOnNewSide(hunks: Hunk[], decls: Fact[]): boolean {
  for (const d of decls) {
    const onNew = hunkLineText(
      hunks,
      "new",
      d.line,
    );

    const onOld = hunkLineText(
      hunks,
      "old",
      d.line,
    );

    if (
      onNew &&
      declaresName(onNew, d.name) &&
      !(onOld && declaresName(onOld, d.name))
    )
      return true;
  }

  return false;
}
