/** SIGINT/SIGTERM закрывают базу на границе await. Поверх незавершённого writeRepo close не зовётся. */

type Closable = { close: () => void };

let db: Closable | null = null;
let inWrite = 0;
let stop = false;

export function bindIndexDb(next: Closable): void {
  db = next;
}

export function clearIndexDb(): void {
  db = null;
}

export function enterWrite(): void {
  inWrite += 1;
}

export function leaveWrite(): void {
  inWrite = Math.max(0, inWrite - 1);

  if (stop) finishStop();
}

function finishStop(): void {
  if (inWrite > 0) return;

  try {
    db?.close();
  }

  catch {
    /* уже закрыта */
  }

  db = null;
  process.exit(130);
}

/** Между await: если сигнал уже пришёл и записи нет — закрыть и выйти. */
export function checkpoint(): void {
  if (stop) finishStop();
}

export function installShutdown(): void {
  const onStop = () => {
    stop = true;
    finishStop();
  };

  process.once("SIGINT", onStop);
  process.once("SIGTERM", onStop);
}

/** Только CLI связывает библиотечную запись с глобальными обработчиками сигналов. */
export const cliWriteLifecycle = {
  opened: bindIndexDb,
  closed: clearIndexDb,
  enterWrite,
  leaveWrite,
  checkpoint,
};
