import { installShutdown } from "../../../cli/shutdown.ts";
import { startPersistentWorker } from "./worker/persistent.ts";
import { startOneShotWorker } from "./worker/one-shot.ts";

installShutdown();
process.once("disconnect", () => process.exit(130));

if (process.env.FILEGRAPH_PERSISTENT_TS === "1") startPersistentWorker();

else startOneShotWorker();
