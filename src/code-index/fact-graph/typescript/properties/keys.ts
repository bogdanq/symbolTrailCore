/** Ключ свойства разрешается через тип объекта, независимо от значения и binding. */
import {
  getTokenAtPosition,
  isArrayLiteralExpression,
  isBinaryExpression,
  isObjectBindingPattern,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyAssignment,
  SyntaxKind,
  type Node as TsNode,
  type ObjectLiteralExpression,
  type PropertyAssignment,
} from "../../../ts-runtime/ast.ts";
import { TypeFlags, type Symbol, type Type } from "../../../ts-runtime/sync.ts";
import type { Fact } from "../../model/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import {
  propertyContext,
  staticPropertyName,
  type PropertyContainer,
} from "./context.ts";

export class PropertyKeyResolver {
  private readonly types = new WeakMap<PropertyContainer, Type | undefined>();

  private readonly properties = new Map<
    number,
    Map<string, Symbol | undefined>
  >();

  constructor(private readonly session: TscSession) {}

  resolve(
    absolutePath: string,
    fact: Fact,
    position: number,
  ): { symbol: Symbol; reason: "union" | "intersection" } | undefined {
    const source = this.session.project.program.getSourceFile(absolutePath);

    if (!source) return undefined;

    const context = propertyContext(getTokenAtPosition(source, position), fact);

    if (!context) return undefined;

    const type = this.typeOf(context.container);

    if (!type) return undefined;

    const properties =
      this.properties.get(type.id) ?? new Map<string, Symbol | undefined>();

    if (!properties.has(context.name)) {
      properties.set(
        context.name,
        this.session.project.checker.getPropertyOfType(type, context.name),
      );

      this.properties.set(type.id, properties);
    }

    const property = properties.get(context.name);

    return property
      ? {
          symbol: property,
          reason:
            type.flags & TypeFlags.Intersection ? "intersection" : "union",
        }
      : undefined;
  }

  private typeOf(container: PropertyContainer): Type | undefined {
    if (this.types.has(container)) return this.types.get(container);

    const checker = this.session.project.checker;

    const type = isObjectBindingPattern(container)
      ? checker.getTypeAtLocation(container)
      : (checker.getContextualType(container) ??
        (isObjectLiteralExpression(container)
          ? this.assignmentType(container)
          : undefined));

    const defined = type ? checker.getNonNullableType(type) : undefined;
    this.types.set(container, defined);

    return defined;
  }

  /** В assignment-pattern источником служит правая часть, а не тип левой записи. */
  private assignmentType(object: ObjectLiteralExpression): Type | undefined {
    let expression: TsNode = object;

    while (expression.parent && isParenthesizedExpression(expression.parent)) {
      expression = expression.parent;
    }

    const parent = expression.parent;
    const checker = this.session.project.checker;

    if (
      parent &&
      isBinaryExpression(parent) &&
      parent.operatorToken.kind === SyntaxKind.EqualsToken &&
      parent.left === expression
    ) {
      const owner = parent.parent;

      if (owner && isPropertyAssignment(owner) && owner.initializer === parent)
        return this.assignmentPropertyType(owner);

      if (owner && isArrayLiteralExpression(owner)) return undefined;

      return checker.getTypeAtLocation(parent.right);
    }

    if (
      !parent ||
      !isPropertyAssignment(parent) ||
      !parent.parent ||
      !isObjectLiteralExpression(parent.parent)
    )
      return undefined;

    return this.assignmentPropertyType(parent);
  }

  private assignmentPropertyType(parent: PropertyAssignment): Type | undefined {
    if (!parent.parent || !isObjectLiteralExpression(parent.parent))
      return undefined;

    const checker = this.session.project.checker;
    const source = this.typeOf(parent.parent);
    const name = staticPropertyName(parent.name);

    const property =
      source && name != null
        ? checker.getPropertyOfType(source, name)
        : undefined;

    return property
      ? checker.getTypeOfSymbolAtLocation(property, parent)
      : undefined;
  }
}
