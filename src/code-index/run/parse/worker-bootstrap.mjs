/** Нативный вход нужен Node, который ещё не умеет загружать TypeScript воркера. */
import { register } from "tsx/esm/api";

register();

const { default: parseWorker } = await import("./parse-worker.ts");

export default parseWorker;
