/** Консоль: `find({ queries: [{ name: "foo" }] })` / JSON tools/call → tool + args. Не фильтры `symbol:foo` (parse-query). */

export type McpCall = {
  tool: string;
  args: Record<string, unknown>;
};

export function parseMcpCall(raw: string): McpCall | { error: string } {
  const text = raw.trim().replace(/^\uFEFF/, "");

  if (!text) {
    return {
      error: 'Пустой вызов. Пример: find({ queries: [{ name: "foo" }] })',
    };
  }

  if (text.startsWith("{")) return fromJson(text);

  return fromCall(text);
}

function fromJson(text: string): McpCall | { error: string } {
  let value: unknown;

  try {
    value = JSON.parse(text);
  }

  catch {
    return {
      error:
        'Невалидный JSON. Пример: {"name":"find","arguments":{"queries":[{"name":"foo"}]}}',
    };
  }

  return unwrapJson(value);
}

function unwrapJson(value: unknown): McpCall | { error: string } {
  if (!isRecord(value)) {
    return { error: "JSON: нужен объект tools/call" };
  }

  const params = isRecord(value.params) ? value.params : undefined;

  if (
    value.method === "tools/call" &&
    params &&
    typeof params.name === "string"
  ) {
    if (params.arguments !== undefined && !isRecord(params.arguments)) {
      return { error: "JSON: arguments должен быть объектом" };
    }

    return {
      tool: params.name,
      args: isRecord(params.arguments) ? params.arguments : {},
    };
  }

  if (
    typeof value.name === "string" &&
    (isRecord(value.arguments) || value.arguments === undefined)
  ) {
    if (
      isRecord(value.arguments) ||
      Object.keys(value).every((k) => k === "name" || k === "arguments")
    ) {
      return {
        tool: value.name,
        args: isRecord(value.arguments) ? value.arguments : {},
      };
    }
  }

  return {
    error:
      'JSON: укажи name (tool) и arguments. Пример: {"name":"find","arguments":{"queries":[{"name":"foo"}]}}',
  };
}

function fromCall(text: string): McpCall | { error: string } {
  const scan = new Scan(text);
  scan.skip();
  const tool = scan.readIdent();

  if (!tool) {
    return {
      error: 'Не разобрать вызов. Пример: find({ queries: [{ name: "foo" }] })',
    };
  }

  scan.skip();

  if (scan.done()) return { tool, args: {} };

  if (scan.peek() === "(") {
    scan.i++;
    scan.skip();

    if (scan.peek() === ")") {
      scan.i++;
      scan.skip();

      if (!scan.done()) return { error: "Лишний текст после вызова" };

      return { tool, args: {} };
    }

    const parsed = scan.readValue();

    if ("error" in parsed) return parsed;

    scan.skip();

    if (scan.peek() !== ")") return { error: "Ожидалась закрывающая )" };

    scan.i++;
    scan.skip();

    if (!scan.done()) return { error: "Лишний текст после вызова" };

    if (!isRecord(parsed.value))
      return { error: "Аргументы tool — объект { ... }" };

    return { tool, args: parsed.value };
  }

  if (scan.peek() === "{") {
    const parsed = scan.readValue();

    if ("error" in parsed) return parsed;

    scan.skip();

    if (!scan.done()) return { error: "Лишний текст после вызова" };

    if (!isRecord(parsed.value))
      return { error: "Аргументы tool — объект { ... }" };

    return { tool, args: parsed.value };
  }

  return {
    error: 'Не разобрать вызов. Пример: find({ queries: [{ name: "foo" }] })',
  };
}

class Scan {
  readonly s: string;
  i = 0;

  constructor(s: string) {
    this.s = s;
  }

  peek(): string | undefined {
    return this.s[this.i];
  }

  done(): boolean {
    return this.i >= this.s.length;
  }

  skip(): void {
    while (this.i < this.s.length && /\s/.test(this.s[this.i]!)) this.i++;
  }

  readIdent(): string | undefined {
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.s.slice(this.i));

    if (!m) return undefined;

    this.i += m[0].length;

    return m[0];
  }

  readValue(): { value: unknown } | { error: string } {
    this.skip();
    const ch = this.peek();

    if (ch === "{") return this.readObject();

    if (ch === "[") return this.readArray();

    if (ch === '"' || ch === "'") return this.readString();

    if (ch === "-" || (ch !== undefined && /[0-9]/.test(ch)))
      return this.readNumber();

    const ident = this.readIdent();

    if (ident === "true") return { value: true };

    if (ident === "false") return { value: false };

    if (ident === "null") return { value: null };

    if (ident) return { value: ident };

    return { error: "Не разобрать значение" };
  }

  readObject(): { value: Record<string, unknown> } | { error: string } {
    this.i++;
    const out: Record<string, unknown> = {};

    for (;;) {
      this.skip();

      if (this.peek() === "}") {
        this.i++;

        return { value: out };
      }

      const key = this.readKey();

      if ("error" in key) return key;

      this.skip();

      if (this.peek() !== ":")
        return { error: `Ожидалось : после ключа ${key.value}` };

      this.i++;
      const val = this.readValue();

      if ("error" in val) return val;

      out[key.value] = val.value;
      this.skip();

      if (this.peek() === ",") {
        this.i++;
        continue;
      }

      if (this.peek() === "}") {
        this.i++;

        return { value: out };
      }

      return { error: "Ожидалась , или } в объекте" };
    }
  }

  readArray(): { value: unknown[] } | { error: string } {
    this.i++;
    const out: unknown[] = [];

    for (;;) {
      this.skip();

      if (this.peek() === "]") {
        this.i++;

        return { value: out };
      }

      const val = this.readValue();

      if ("error" in val) return val;

      out.push(val.value);
      this.skip();

      if (this.peek() === ",") {
        this.i++;
        continue;
      }

      if (this.peek() === "]") {
        this.i++;

        return { value: out };
      }

      return { error: "Ожидалась , или ] в массиве" };
    }
  }

  readKey(): { value: string } | { error: string } {
    this.skip();
    const ch = this.peek();

    if (ch === '"' || ch === "'") return this.readString();

    const ident = this.readIdent();

    if (!ident) return { error: "Ожидался ключ" };

    return { value: ident };
  }

  readString(): { value: string } | { error: string } {
    const quote = this.peek();

    if (quote !== '"' && quote !== "'") return { error: "Ожидалась строка" };

    this.i++;
    let out = "";

    while (!this.done()) {
      const ch = this.s[this.i]!;

      if (ch === quote) {
        this.i++;

        return { value: out };
      }

      if (ch === "\\") {
        this.i++;
        const esc = this.peek();

        if (esc === undefined) return { error: "Обрыв строки" };

        this.i++;

        const map: Record<string, string> = {
          '"': '"',
          "'": "'",
          "\\": "\\",
          n: "\n",
          r: "\r",
          t: "\t",
        };

        out += map[esc] ?? esc;
        continue;
      }

      if (ch === "\n") return { error: "Обрыв строки" };

      out += ch;
      this.i++;
    }

    return { error: "Обрыв строки" };
  }

  readNumber(): { value: number } | { error: string } {
    const m = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(
      this.s.slice(this.i),
    );

    if (!m) return { error: "Не разобрать число" };

    this.i += m[0].length;

    return { value: Number(m[0]) };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
