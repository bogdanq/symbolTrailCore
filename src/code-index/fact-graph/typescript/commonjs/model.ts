import type { Node as TsNode, SourceFile } from "../../../ts-runtime/ast.ts";

export const CommonJsBase = {
  ModuleObject: "module-object",
  ModuleExports: "module",
  Exports: "exports",
} as const;

export type CommonJsPath = {
  base: (typeof CommonJsBase)[keyof typeof CommonJsBase];
  members: string[];
  unstable?: boolean;
};

export type FileAnalysis = {
  source: SourceFile;
  paths: WeakMap<TsNode, CommonJsPath | undefined>;
  aliases: Set<string>;
  writes: Set<string>;
};

export function pathKey(path: CommonJsPath): string {
  return JSON.stringify([path.base, path.members]);
}
