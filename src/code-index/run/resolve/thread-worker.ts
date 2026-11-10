/** Поток читает общий буфер файлов, сохраняя собственный TS-контекст. */
import { parentPort } from "node:worker_threads";
import { createSemanticWorkerService } from "./worker-service.ts";

if (!parentPort) throw new Error("Semantic thread requires a parent port");

const port = parentPort;

const service = createSemanticWorkerService(
  (message) => port.postMessage(message),
  () => port.close(),
);

port.once("close", service.close);
port.on("message", service.receive);
