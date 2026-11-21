/** Локальные ответы привязаны и к сессии снимка, и к точному проекту TSC. */
import type { Project } from "../../ts-runtime/sync.ts";
import type { TscSession } from "./session.ts";

export function createSessionMemo<Value>(create: () => Value) {
  const sessions = new WeakMap<
    TscSession,
    WeakMap<Project, { value: Value }>
  >();

  return (session: TscSession): Value => {
    let projects = sessions.get(session);

    if (!projects) {
      projects = new WeakMap();
      sessions.set(session, projects);
    }

    let memo = projects.get(session.project);

    if (!memo) {
      memo = { value: create() };
      projects.set(session.project, memo);
    }

    return memo.value;
  };
}
