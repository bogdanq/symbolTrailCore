/** Отказ допуска по бюджету разрешает повторить запуск с меньшим числом исполнителей. */
export class MemoryAdmissionError extends Error {
  constructor() {
    super("TS memory budget cannot admit the requested working set");
    this.name = "MemoryAdmissionError";
  }
}
