/** Загрузчик TypeScript для семантического потока на поддерживаемом Node. */
import { register } from "tsx/esm/api";

register();

await import("./thread-worker.ts");
