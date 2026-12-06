import {
  languageFromPath,
  oneLight,
  SyntaxHighlighter,
} from "./code-highlight";

const signatureStyle = {
  margin: 0,
  padding: "0.5rem",
  background: "#fff",
  fontSize: "13px",
};

export function CodeSignature({
  signature,
  path,
}: {
  signature?: string;
  path: string;
}) {
  if (!signature?.trim()) return null;

  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-[13px] text-gray-500">
        сигнатура
      </figcaption>
      <SyntaxHighlighter
        className="overflow-auto rounded-md border border-gray-200"
        language={languageFromPath(path)}
        style={oneLight}
        customStyle={signatureStyle}
      >
        {signature}
      </SyntaxHighlighter>
    </figure>
  );
}
