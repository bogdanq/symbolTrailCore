import {
  isObject,
  readKey,
  requiredString,
  requiredNumber,
  requiredBoolean,
  optionalString,
  isItemList,
} from "../common/handlers";
import { isFileHead } from "../files/handlers";
import { isChainRow } from "../chain/handlers";
import { isDeclKind } from "../chain/types";
import { isHeatRow } from "../heat/handlers";
import { GRAPH_EDGE_KINDS } from "../../shared/components/graph/types";
import type { GraphPage, NodeDetail } from "./types";
import type {
  CanvasNode,
  CanvasEdge,
  HeatPoint,
} from "@/shared/components/graph-canvas";

function isNode(value: unknown): value is CanvasNode {
  if (!isObject(value)) return false;

  const type = readKey(value, "type");

  return (
    requiredString(value, "id") &&
    requiredString(value, "label") &&
    ["file", "repo", "folder"].every((key) => optionalString(value, key)) &&
    (!Object.hasOwn(value, "declKind") ||
      isDeclKind(readKey(value, "declKind"))) &&
    (type === "repo" || type === "file" || type === "symbol")
  );
}

function isEdge(value: unknown): value is CanvasEdge {
  if (!isObject(value)) return false;

  const kind = readKey(value, "kind");
  const site = readKey(value, "site");

  return (
    requiredString(value, "from") &&
    requiredString(value, "to") &&
    (kind === undefined || GRAPH_EDGE_KINDS.some((entry) => entry === kind)) &&
    (site === undefined ||
      (isObject(site) &&
        requiredString(site, "name") &&
        requiredNumber(site, "line")))
  );
}

function isHeat(value: unknown): value is HeatPoint {
  return (
    isObject(value) &&
    requiredString(value, "id") &&
    requiredString(value, "label") &&
    requiredNumber(value, "shas") &&
    ["lines", "size"].every(
      (key) => readKey(value, key) === null || requiredNumber(value, key),
    )
  );
}

export function isGraphPage(value: unknown): value is GraphPage {
  if (!isObject(value)) return false;

  const layout = readKey(value, "layout");

  return (
    isItemList(readKey(value, "nodes"), isNode) &&
    isItemList(readKey(value, "edges"), isEdge) &&
    isItemList(readKey(value, "heat"), isHeat) &&
    (layout === "graph" || layout === "folders" || layout === "heat") &&
    ["totalNodes", "totalEdges", "cycles"].every((key) =>
      requiredNumber(value, key),
    )
  );
}

export function isNodeDetail(value: unknown): value is NodeDetail {
  if (!isObject(value)) return false;

  const directory = readKey(value, "directory");

  return (
    (readKey(value, "file") === null || isFileHead(readKey(value, "file"))) &&
    (readKey(value, "decl") === null || isChainRow(readKey(value, "decl"))) &&
    (readKey(value, "heat") === null || isHeatRow(readKey(value, "heat"))) &&
    (directory === null ||
      (isObject(directory) &&
        requiredString(directory, "repo") &&
        requiredString(directory, "path"))) &&
    ["fanIn", "fanOut", "testCalls", "callers"].every((key) =>
      requiredNumber(value, key),
    ) &&
    requiredBoolean(value, "dead")
  );
}
