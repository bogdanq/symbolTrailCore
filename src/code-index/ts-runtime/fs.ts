/** Виртуальная файловая система мира; undefined передаёт чтение обычному диску. */
export interface FileSystem {
  fileExists?: (file: string) => boolean | undefined;
  directoryExists?: (directory: string) => boolean | undefined;
  readFile?: (file: string) => string | null | undefined;
  readFileVersion?: (file: string) => string | undefined;
  readDirectory?: (
    directory: string,
    extensions?: readonly string[],
    exclude?: readonly string[],
    include?: readonly string[],
    depth?: number,
  ) => string[] | undefined;
  realpath?: (file: string) => string | undefined;
}
