import ts from "typescript";

/** tsconfig часто содержит комментарии и висячие запятые. */
export function parseJsonc(raw: string): unknown {
  const parsed = ts.parseConfigFileTextToJson("tsconfig.json", raw);

  if (parsed.error) {
    throw new Error(
      ts.flattenDiagnosticMessageText(parsed.error.messageText, "\n"),
    );
  }

  return parsed.config;
}
