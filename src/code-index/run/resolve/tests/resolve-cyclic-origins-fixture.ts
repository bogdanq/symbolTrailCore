import type { TestContext } from "node:test";
import { buildRepoIndex } from "../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { fixtureRepos, outsidePackage } from "./resolve-fixture.ts";

export function cyclicFixture(test: TestContext, extension: string) {
  const directories = fixtureRepos(test, {
    left: {
      "package.json": '{"name":"@x/left"}',
      [`index.${extension}`]: [
        'import { other } from "@x/right";',
        "export class Base { work() {} }",
        "export function make() { return { exact() {} }; }",
        "export function use() { return other().foreign(); }",
      ].join("\n"),
    },
    right: {
      "package.json": '{"name":"@x/right"}',
      [`index.${extension}`]: [
        'import { make } from "@x/left";',
        "export function other() { return { foreign() {} }; }",
        "export function use() { return make().exact(); }",
      ].join("\n"),
    },
    app: {
      ...outsidePackage(),
      [`index.${extension}`]: [
        'import { Base, make } from "@x/left";',
        'import { other } from "@x/right";',
        'import { external } from "outside";',
        "export class Child extends Base { work() {} }",
        "make().exact();",
        "other().foreign();",
        "make().missing();",
        "external(1);",
        'external("x");',
      ].join("\n"),
    },
  });

  const { snapshots } = buildRepoIndex(
    Object.entries(directories).map(([name, root]) => ({ name, path: root })),
    createJavascriptPack,
  );

  return snapshots;
}
