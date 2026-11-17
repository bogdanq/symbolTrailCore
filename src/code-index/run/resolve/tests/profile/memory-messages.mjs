/** Детерминированные показатели проверяют прохождение ready/done через настоящий IPC. */
const sessions = {
  apisCreated: 0,
  apisReused: 0,
  astCreated: 0,
  astReused: 0,
  programsCreated: 0,
  programsReused: 0,
  invalidations: 0,
  retainedApis: 0,
};

const usage = (heapBytes) => ({
  heapBytes,
  externalBytes: heapBytes / 2,
  sessions,
  root: "app",
});

process.on("message", (message) => {
  if (message.type === "init") {
    process.send({ type: "ready", factPatches: true, usage: usage(1024) });

    return;
  }

  if (message.type === "job") {
    process.send({
      type: "done",
      result: {
        seq: message.job.seq,
        facts: message.job.facts,
        libs: [],
        elapsedMs: 1,
      },
      usage: usage(8192),
    });

    return;
  }

  if (message.type === "close") {
    process.send({ type: "closed" }, () => process.disconnect());
  }
});
