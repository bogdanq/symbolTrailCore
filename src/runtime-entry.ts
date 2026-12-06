export function runtimeEntry(
  base: string,
  source: string,
  packaged: string,
): URL {
  return new URL(base.endsWith(".mjs") ? packaged : source, base);
}
