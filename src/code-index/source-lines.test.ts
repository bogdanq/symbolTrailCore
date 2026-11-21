import { it } from "node:test";
import assert from "node:assert/strict";
import { SourceLines } from "./source-lines.ts";
import { byteOffsetToLine } from "./git/span-lines.ts";

it("indexes empty, CRLF, Unicode and trailing lines in source offset units", () => {
  for (const text of ["", "a", "\n", "я😀\r\nb\n\n", "a\rb"]) {
    for (const source of [text, Buffer.from(text)]) {
      const lines = new SourceLines(source);

      for (let offset = -1; offset <= source.length + 1; offset++) {
        assert.equal(lines.lineAt(offset), byteOffsetToLine(source, offset));
      }
    }
  }
});
