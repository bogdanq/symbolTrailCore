/** paths/baseUrl из tsconfig/jsconfig; конфиги не становятся вершинами графа. */
export type { PathAliases } from "./path-aliases/types.ts";
export { aliasResolve, loadPathAliases } from "./path-aliases/resolver.ts";
export { mapAliasTargets } from "./path-aliases/targets.ts";
export { parseJsonc } from "./path-aliases/jsonc.ts";
export { resolutionConfigFiles } from "./path-aliases/config-files.ts";
