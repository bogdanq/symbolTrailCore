/** Совместимая точка импорта AST-хелперов; реализации сгруппированы по назначению. */
export {
  TYPE_NODES,
  SKIP_VALUE_NODES,
  FUNCTION_NODES,
  CLASS_NODES,
  IDENT_NODES,
} from "./ast/kinds.ts";

export {
  sameSpan,
  childOfType,
  unwrap,
  isFunctionOrClass,
  type AstNode,
} from "./ast/nodes.ts";

export { assignedThisMember, assignedName, memberName } from "./ast/names.ts";
export { calleeOf, objectPath } from "./ast/calls.ts";
export { signatureOf, declSpanStart, refAccess } from "./ast/source.ts";

export {
  collectArgs,
  collectJsxArgs,
  isIntrinsicJsx,
} from "./ast/arguments.ts";
