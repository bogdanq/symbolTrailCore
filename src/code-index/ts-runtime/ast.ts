import ts from "typescript";

export {
  SyntaxKind,
  getJSDocReturnType,
  getJSDocType,
  isArrayBindingPattern,
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isBinaryExpression,
  isBindingElement,
  isBlock,
  isBreakStatement,
  isCallExpression,
  isComputedPropertyName,
  isConditionalExpression,
  isConstTypeReference,
  isElementAccessExpression,
  isExportAssignment,
  isExportDeclaration,
  isExportSpecifier,
  isExternalModuleReference,
  isFunctionDeclaration,
  isFunctionExpression,
  isFunctionLike,
  isGetAccessorDeclaration,
  isIdentifier,
  isIfStatement,
  isImportClause,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isImportSpecifier,
  isJsxAttribute,
  isJsxAttributes,
  isJsxNamespacedName,
  isMethodDeclaration,
  isNewExpression,
  isNoSubstitutionTemplateLiteral,
  isNonNullExpression,
  isNumericLiteral,
  isObjectBindingPattern,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isPropertyDeclaration,
  isReturnStatement,
  isSatisfiesExpression,
  isSetAccessorDeclaration,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isSourceFile,
  isStringLiteral,
  isSwitchStatement,
  isTypeNode,
  isVariableDeclaration,
} from "typescript";

export type {
  Node,
  SourceFile,
  ArrayLiteralExpression,
  JsxAttributes,
  ObjectBindingPattern,
  ObjectLiteralExpression,
  PropertyAssignment,
} from "typescript";

export const isParameterDeclaration = ts.isParameter;
export const isTypeAssertion = ts.isTypeAssertionExpression;

type Navigation = {
  getTokenAtPosition(source: ts.SourceFile, position: number): ts.Node;
  getTouchingPropertyName(source: ts.SourceFile, position: number): ts.Node;
};

function navigationOf(value: unknown): Navigation {
  if (
    typeof value !== "object" ||
    value === null ||
    !("getTokenAtPosition" in value) ||
    typeof value.getTokenAtPosition !== "function" ||
    !("getTouchingPropertyName" in value) ||
    typeof value.getTouchingPropertyName !== "function"
  ) {
    throw new Error(
      "У установленного TypeScript отсутствуют функции навигации AST",
    );
  }

  return value as Navigation;
}

const navigation = navigationOf(ts);

type TokenIndex = {
  starts: Map<number, ts.Node>;
  propertyEnds: Set<number>;
};

const tokensBySource = new WeakMap<ts.SourceFile, TokenIndex>();

function tokenAtPosition(
  source: ts.SourceFile,
  position: number,
  touching: boolean,
): ts.Node {
  let index = tokensBySource.get(source);

  if (!index) {
    const created: TokenIndex = { starts: new Map(), propertyEnds: new Set() };

    const visit = (node: ts.Node): void => {
      if (
        node.kind >= ts.SyntaxKind.FirstToken &&
        node.kind <= ts.SyntaxKind.LastToken &&
        node.pos >= 0 &&
        node.end > node.pos
      ) {
        created.starts.set(node.getStart(source), node);

        if (
          ts.isIdentifier(node) ||
          ts.isPrivateIdentifier(node) ||
          ts.isStringLiteral(node) ||
          ts.isNumericLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node)
        )
          created.propertyEnds.add(node.end);
      }

      ts.forEachChild(node, visit);
    };

    visit(source);
    tokensBySource.set(source, created);
    index = created;
  }

  const token =
    touching && index.propertyEnds.has(position)
      ? undefined
      : index.starts.get(position);

  return (
    token ??
    (touching
      ? navigation.getTouchingPropertyName(source, position)
      : navigation.getTokenAtPosition(source, position))
  );
}

export function getTokenAtPosition(
  source: ts.SourceFile,
  position: number,
): ts.Node {
  return tokenAtPosition(
    source,
    position,
    false,
  );
}

export function getTouchingPropertyName(
  source: ts.SourceFile,
  position: number,
): ts.Node {
  return tokenAtPosition(
    source,
    position,
    true,
  );
}
