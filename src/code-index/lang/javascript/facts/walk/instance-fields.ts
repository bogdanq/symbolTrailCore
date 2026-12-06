/** Поля экземпляра из первых присваиваний лексическому this в методах. */
import {
  CLASS_NODES,
  FUNCTION_NODES,
  TYPE_NODES,
  isFunctionOrClass,
  memberName,
  type AstNode,
} from "./ast.ts";
import type { WalkContext } from "./context.ts";
import { emit } from "./fact-emission.ts";
import { takeIdent } from "./taken.ts";
import { isStaticMember } from "./member-ownership.ts";
import { isConstructorName } from "./ast/names.ts";

function collectAssignments(
  ctx: WalkContext,
  node: AstNode,
  members: Set<string>,
): void {
  if (
    CLASS_NODES.has(node.type) ||
    TYPE_NODES.has(node.type) ||
    node.type === "method_definition" ||
    (FUNCTION_NODES.has(node.type) && node.type !== "arrow_function")
  )
    return;

  if (node.type === "assignment_expression") {
    const left = node.childForFieldName("left");

    const property =
      left?.type === "member_expression" &&
      left.childForFieldName("object")?.type === "this"
        ? left.childForFieldName("property")
        : null;

    const name = memberName(property);

    if (property && name && !members.has(name)) {
      members.add(name);
      takeIdent(ctx, property);

      if (!isFunctionOrClass(node.childForFieldName("right"))) {
        const declaration = emit(
          ctx,
          property,
          {
            role: "decl",
            name,
            declKind: "variable",
            object: "this",
            declarationOwner: ctx.classDeclaration,
            span_start: node.startIndex,
            span_end: node.endIndex,
          },
        );

        ctx.assignedDeclarations.set(node.startIndex, declaration);
      }
    }
  }

  for (const child of node.namedChildren) {
    collectAssignments(
      ctx,
      child,
      members,
    );
  }
}

function collectParameterProperties(node: AstNode, members: Set<string>): void {
  const parameters = node.childForFieldName("parameters");

  for (const parameter of parameters?.namedChildren ?? []) {
    if (
      !parameter.children.some(
        (child) =>
          child.type === "accessibility_modifier" || child.type === "readonly",
      )
    )
      continue;

    const name = memberName(parameter.childForFieldName("pattern"));

    if (name) members.add(name);
  }
}

function classAssignmentRoots(
  body: AstNode,
  members: Set<string>,
): AstNode[][] {
  const constructors: AstNode[] = [];
  const methods: AstNode[] = [];
  const initializers: AstNode[] = [];

  for (const member of body.namedChildren) {
    const method = member.type === "method_definition";

    if (
      (!method &&
        member.type !== "field_definition" &&
        member.type !== "public_field_definition") ||
      isStaticMember(member)
    )
      continue;

    const nameNode = member.childForFieldName("name");
    const constructor = method && isConstructorName(nameNode);

    const name = constructor
      ? "constructor"
      : memberName(member.childForFieldName("property") ?? nameNode);

    if (name) members.add(name);

    const value =
      member.childForFieldName("body") ?? member.childForFieldName("value");

    if (constructor) {
      collectParameterProperties(member, members);

      if (value) constructors.push(value);
    }

    else if (value) {
      (method ? methods : initializers).push(value);
    }
  }

  return [constructors, methods, initializers];
}

export function emitInstanceFields(ctx: WalkContext, node: AstNode): void {
  const body = node.childForFieldName("body");

  if (!body) return;

  const members = new Set<string>();
  const groups = classAssignmentRoots(body, members);

  for (const roots of groups) {
    for (const root of roots) {
      collectAssignments(
        ctx,
        root,
        members,
      );
    }
  }
}
