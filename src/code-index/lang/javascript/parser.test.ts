import assert from "node:assert/strict";
import { it } from "node:test";
import { parseFile } from "./parser.ts";

it("keeps type annotations invalid in JavaScript while accepting TypeScript files", () => {
  const code = "export function read(value: number): number { return value; }";

  for (const extension of ["js", "jsx"]) {
    const root = parseFile(`entry.${extension}`, code);

    assert.ok(root);

    assert.equal(
      root.hasError,
      true,
      extension,
    );
  }

  const root = parseFile("entry.ts", code);

  assert.ok(root);
  assert.equal(root.hasError, false);
});

it("accepts JSX in JavaScript and typed JSX in TSX files", () => {
  for (const extension of ["js", "jsx"]) {
    const root = parseFile(
      `entry.${extension}`,
      "export const View = () => <section><Child /></section>;",
    );

    assert.ok(root);

    assert.equal(
      root.hasError,
      false,
      extension,
    );

    const member = parseFile(
      `member.${extension}`,
      "export const View = () => <module.default />;",
    );

    assert.ok(member);

    assert.equal(
      member.hasError,
      false,
      extension,
    );
  }

  const root = parseFile(
    "entry.tsx",
    "export const View = (props: { title: string }) => <h1>{props.title}</h1>;",
  );

  assert.ok(root);
  assert.equal(root.hasError, false);
});
