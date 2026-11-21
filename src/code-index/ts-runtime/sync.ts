/** Семантические запросы работают с обычным JS checker в текущем процессе. */
export { SymbolFlags, TypeFlags } from "typescript";
export { API, Snapshot } from "./session.ts";
export { Checker } from "./semantic/checker.ts";
export { NodeHandle } from "./semantic/node-handle.ts";
export { Program, Project } from "./semantic/project.ts";
export { Symbol, Type, Signature } from "./semantic/values.ts";
