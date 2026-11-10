import type { FileHead, FileSlice } from "@/api/files/types";

export function fileFromHead(
  head: FileHead,
  files: readonly FileSlice[],
): FileSlice {
  for (const file of files) {
    if (file.repo === head.repo && file.id === head.id) {
      return file;
    }
  }

  return {
    ...head,
    out: [],
    in: [],
    exports: {},
  };
}
