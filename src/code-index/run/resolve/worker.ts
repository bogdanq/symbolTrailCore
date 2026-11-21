/** Процессный адаптер общего протокола семантического исполнителя. */
import { createSemanticWorkerService } from "./worker-service.ts";

if (!process.send) throw new Error("Semantic worker requires IPC");

const service = createSemanticWorkerService(
  (message) => {
    process.send!(message);
  },
  () => {
    if (process.connected) process.disconnect?.();
  },
);

process.once("disconnect", service.close);
process.once("exit", service.close);
process.on("message", service.receive);
