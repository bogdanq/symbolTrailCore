import assert from "node:assert/strict";

/** Полнота проверяется отдельно для каждой адресной области карточки. */
export function assertSelection(
  text: string,
  expected: { total: number; shown: number; start?: number; scope?: string },
): void {
  const { total, shown, start = 0, scope } = expected;
  const prefix = `selection${scope === undefined ? "" : ` ${JSON.stringify(scope)}`} `;

  const summary = text.split("\n").find((line) => line.startsWith(prefix));

  if (start + shown === total) {
    assert.equal(
      summary,
      undefined,
      text,
    );

    return;
  }

  assert.ok(summary, text);

  assert.ok(
    summary.startsWith(`${prefix}${start}+${shown}/${total} partial`),
    summary,
  );
}
