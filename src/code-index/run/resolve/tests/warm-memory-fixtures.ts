import { createSharedFileBlocks } from "../../../ts-runtime/shared-files.ts";

export function sharedVersions() {
  const first = new SharedArrayBuffer(10);
  const second = new SharedArrayBuffer(20);
  const changed = new SharedArrayBuffer(15);

  const before = createSharedFileBlocks(
    [
      { path: "/first.ts", hash: "a", bytes: first },
      { path: "/second.ts", hash: "b", bytes: second },
    ],
    [],
  );

  const after = createSharedFileBlocks(
    [
      { path: "/first.ts", hash: "c", bytes: changed },
      { path: "/second.ts", hash: "b", bytes: second },
    ],
    [],
  );

  return { before, after, second };
}
