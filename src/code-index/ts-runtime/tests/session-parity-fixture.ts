export function parityFiles(extension: string) {
  const options = { allowJs: true, noLib: true, noEmit: true, types: [] };
  const entry = 'import { pick } from "@pick"; pick();';

  const files = {
    "tsconfig.json": JSON.stringify({
      compilerOptions: options,
      files: [`entry.${extension}`, `provider.${extension}`],
      references: [{ path: "./config" }],
    }),
    "tsconfig.app.json": JSON.stringify({
      compilerOptions: {
        ...options,
        paths: { "@pick": [`./provider.${extension}`] },
      },
    }),
    "config/tsconfig.json": JSON.stringify({
      compilerOptions: {
        ...options,
        paths: { "@pick": [`../provider.${extension}`] },
      },
      files: [`../external.${extension}`],
    }),
    "nested/tsconfig.json": JSON.stringify({
      compilerOptions: {
        ...options,
        paths: { "@pick": [`./provider.${extension}`] },
      },
      include: [`*.${extension}`],
      exclude: [`excluded.${extension}`],
    }),
    "base/tsconfig.base.json": JSON.stringify({
      compilerOptions: {
        ...options,
        baseUrl: ".",
        paths: { "@pick": [`./provider.${extension}`] },
      },
    }),
    "inherited/tsconfig.json": JSON.stringify({
      extends: "../base/tsconfig.base.json",
      files: [`entry.${extension}`],
    }),
    [`entry.${extension}`]: entry,
    [`external.${extension}`]: entry,
    [`nested/entry.${extension}`]: entry,
    [`nested/excluded.${extension}`]: entry,
    [`inherited/entry.${extension}`]: entry,
    [`provider.${extension}`]: "export function pick() { return 1; }",
    [`nested/provider.${extension}`]: "export function pick() { return 2; }",
    [`base/provider.${extension}`]: "export function pick() { return 3; }",
  };

  return files;
}
