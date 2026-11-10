import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import ts from "typescript";
import { API } from "./sync.ts";
import { getTokenAtPosition, getTouchingPropertyName } from "./ast.ts";

it("preserves ordinary TypeScript token identity at names and boundaries", () => {
  const code = `const emoji = "😀";
type Options = { run: () => number; "title": string };
const object: Options = { run() { return 1; }, title: "value" };
class Box { #value = 1; read() { return this.#value; } }
const element = <Widget title="value" />;
object.run();`;

  const source = ts.createSourceFile(
    "entry.tsx",
    code,
    ts.ScriptTarget.Latest,
    true,
  );

  const navigation = ts as unknown as {
    getTokenAtPosition(source: ts.SourceFile, position: number): ts.Node;
    getTouchingPropertyName(source: ts.SourceFile, position: number): ts.Node;
  };

  for (let position = 0; position <= code.length; position++) {
    assert.equal(
      getTokenAtPosition(source, position),
      navigation.getTokenAtPosition(source, position),
      `token at ${position}`,
    );

    assert.equal(
      getTouchingPropertyName(source, position),
      navigation.getTouchingPropertyName(source, position),
      `property name at ${position}`,
    );
  }
});

it("keeps stable handles and distinct identities across local compiler snapshots", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ts-runtime-"));
  const file = path.join(directory, "entry.ts");
  const api = new API({ cwd: directory });

  try {
    fs.writeFileSync(file, "export const first = 1; export const second = 2;");

    const firstSnapshot = api.updateSnapshot({ openFiles: [file] });
    const firstProject = firstSnapshot.getProjects()[0]!;
    const firstSource = firstProject.program.getSourceFile(file)!;
    const statement = firstSource.statements[0]!;
    const sourceHandle = firstProject.handle(firstSource);
    const statementHandle = firstProject.handle(statement);

    assert.equal(firstSource.pos, statement.pos);
    assert.notEqual(sourceHandle.index, statementHandle.index);

    const first = firstProject.checker.getSymbolAtPosition(file, 13);
    const second = firstProject.checker.getSymbolAtPosition(file, 37);

    const firstType = firstProject.checker.getTypeAtLocation(
      getTokenAtPosition(firstSource, 13),
    );

    assert.ok(first && second);
    assert.notEqual(first.id, second.id);
    assert.equal(firstProject.checker.getSymbolAtPosition(file, 13), first);

    const secondSnapshot = api.updateSnapshot({ openFiles: [file] });
    const secondProject = secondSnapshot.getProjects()[0]!;
    const secondSource = secondProject.program.getSourceFile(file)!;

    assert.notEqual(firstSnapshot.id, secondSnapshot.id);
    assert.notEqual(firstProject, secondProject);
    assert.notEqual(firstProject.checker, secondProject.checker);
    assert.equal(firstSource, secondSource);

    const next = secondProject.checker.getSymbolAtPosition(file, 13);

    const nextType = secondProject.checker.getTypeAtLocation(
      getTokenAtPosition(secondSource, 13),
    );

    assert.notEqual(next, first);
    assert.notEqual(next?.id, first.id);
    assert.notEqual(nextType.id, firstType.id);

    assert.equal(
      statementHandle.resolve(secondProject),
      secondSource.statements[0],
    );

    firstSnapshot.dispose();
    assert.throws(() => firstSnapshot.getProjects(), /disposed/);
    assert.equal(secondSnapshot.getProjects()[0], secondProject);

    api.close();
    assert.throws(() => api.updateSnapshot(), /closed/);
  }

  finally {
    api.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
