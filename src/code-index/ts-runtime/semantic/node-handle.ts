import ts from "typescript";
import type { Project } from "./project.ts";

type SourceNodes = {
  nodes: (ts.Node | undefined)[];
  ordinals: WeakMap<ts.Node, number>;
};

const sourceNodes = new WeakMap<ts.SourceFile, SourceNodes>();

function nodesOf(source: ts.SourceFile): SourceNodes {
  let index = sourceNodes.get(source);

  if (!index) {
    const created: SourceNodes = {
      nodes: [undefined],
      ordinals: new WeakMap(),
    };

    const visit = (node: ts.Node): void => {
      if (created.ordinals.has(node)) return;

      created.ordinals.set(node, created.nodes.length);
      created.nodes.push(node);

      if ("jsDoc" in node && Array.isArray(node.jsDoc)) {
        for (const item of node.jsDoc as readonly unknown[]) {
          if (typeof item === "object" && item !== null && "kind" in item) {
            visit(item as ts.Node);
          }
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(source);
    sourceNodes.set(source, created);
    index = created;
  }

  return index;
}

export class NodeHandle {
  readonly path: string;
  readonly index: number;
  readonly kind: ts.SyntaxKind;

  constructor(private readonly node: ts.Node) {
    const source = node.getSourceFile();
    const index = nodesOf(source);
    let ordinal = index.ordinals.get(node);

    if (ordinal === undefined) {
      ordinal = index.nodes.length;
      index.nodes.push(node);
      index.ordinals.set(node, ordinal);
    }

    this.path = source.fileName;
    this.index = ordinal;
    this.kind = node.kind;
  }

  resolve(project?: Project): ts.Node | undefined {
    if (!project) return this.node;

    const source = project.program.getSourceFile(this.path);

    if (!source) return undefined;

    const node = nodesOf(source).nodes[this.index];

    return node?.kind === this.kind ? node : undefined;
  }
}
