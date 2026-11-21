/** Единый формат копируемого MCP-вызова для переходов и продолжений карточки. */
export function formatCardCall(
  name: string,
  args: Record<string, unknown>,
): string {
  const fields = Object.entries(args)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`);

  return `${name}({ queries: [{ ${fields.join(", ")} }] })`;
}
