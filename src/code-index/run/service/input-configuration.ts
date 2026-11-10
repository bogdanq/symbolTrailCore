import type ts from "typescript";
import { typescriptText } from "../../ts-runtime/source-text.ts";
import type { FileVersion } from "./input-read.ts";

type InputReader = (
  file: string,
  optional: boolean,
  configuration: boolean,
) => FileVersion | null;

export function configurationSystem(
  system: ts.System,
  read: (file: string, configuration: boolean) => FileVersion | null,
): ts.System {
  return {
    ...system,
    fileExists: (file) => read(file, true) !== null,
    readFile: (file) => {
      const captured = read(file, true);

      if (!captured) return undefined;

      if (captured.bytes)
        return typescriptText(
          Buffer.from(
            captured.bytes.buffer,
            captured.bytes.byteOffset,
            captured.bytes.byteLength,
          ),
        );

      return captured.configurationText;
    },
  };
}

export function readOptionalInput(
  file: string,
  configuration: boolean,
  get: InputReader,
  onDirectory: (file: string) => void,
): FileVersion | null {
  try {
    return get(
      file,
      true,
      configuration,
    );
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
