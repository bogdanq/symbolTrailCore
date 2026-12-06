import type ts from "typescript";
import { typescriptText } from "../../ts-runtime/source-text.ts";
import type { FileVersion } from "./input-read.ts";

type InputReader = (file: string) => FileVersion | null;

export function configurationSystem(
  system: ts.System,
  read: InputReader,
): ts.System {
  return {
    ...system,
    fileExists: (file) => read(file) !== null,
    readFile: (file) => {
      const captured = read(file);

      if (!captured) return undefined;

      return typescriptText(
        Buffer.from(
          captured.bytes.buffer,
          captured.bytes.byteOffset,
          captured.bytes.byteLength,
        ),
      );
    },
  };
}

export function readOptionalInput(
  file: string,
  get: InputReader,
  onDirectory: (file: string) => void,
): FileVersion | null {
  try {
    return get(file);
  }

  catch (error) {
    if (
      !(error instanceof Error) ||
      !("code" in error) ||
      error.code !== "EISDIR"
    )
      throw error;

    onDirectory(file);

    return null;
  }
}
