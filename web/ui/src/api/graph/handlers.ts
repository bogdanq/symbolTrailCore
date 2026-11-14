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
import { isHeatRow } from "../heat/handlers";
import type { GraphPage, NodeDetail } from "./types";
import type {
  CanvasNode,
  CanvasEdge,
  HeatPoint,
} from "@/shared/components/graph-canvas";

function isNode(value: unknown): value is CanvasNode {
  return (
    isObject(value) &&
    requiredString(value, "id") &&
    requiredString(value, "label") &&
    ["file", "repo", "folder"].every((key) => optionalString(value, key)) &&
    ["repo", "file", "symbol"].includes(String(readKey(value, "type")))
  );
}

function isEdge(value: unknown): value is CanvasEdge {
  return (
    isObject(value) &&
    requiredString(value, "from") &&
    requiredString(value, "to")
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
  return (
    isObject(value) &&
    isItemList(readKey(value, "nodes"), isNode) &&
    isItemList(readKey(value, "edges"), isEdge) &&
    isItemList(readKey(value, "heat"), isHeat) &&
    ["graph", "folders", "heat"].includes(String(readKey(value, "layout"))) &&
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
