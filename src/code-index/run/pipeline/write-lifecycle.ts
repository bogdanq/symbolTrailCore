/** Владелец приложения связывает соединение и защиту записи со своим завершением. */
export type WriteLifecycle = {
  opened?(db: { close(): void }): void;
  closed?(): void;
  enterWrite?(): void;
  leaveWrite?(): void;
  checkpoint?(): void;
};
