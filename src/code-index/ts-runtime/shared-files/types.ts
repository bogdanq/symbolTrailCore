export const SHARED_FILES_VERSION = 1;

export type SharedFileEntry = readonly [
  path: string,
  offset: number,
  length: number,
  hash: string,
  block?: number,
];

export type SharedSourcePlan = {
  files: string[];
  versions: [string, string][];
};

export type SharedFileMetadata = {
  readonly version: typeof SHARED_FILES_VERSION;
  readonly digest: string;
  readonly files: readonly SharedFileEntry[];
  readonly aliases: readonly (readonly [path: string, target: string])[];
};

export type SharedMonolithicFiles = SharedFileMetadata & {
  readonly bytes: SharedArrayBuffer;
  readonly blocks?: undefined;
};

export type SharedFiles =
  | SharedMonolithicFiles
  | (SharedFileMetadata & {
      readonly bytes?: undefined;
      readonly blocks: readonly SharedArrayBuffer[];
    });

export type SharedSourceCapture = {
  readonly path: string;
  readonly hash: string;
  readonly bytes: Uint8Array;
};

export type SharedSourceReader = (
  file: string,
) => SharedSourceCapture | undefined;

export type SharedSourceBlock = {
  readonly path: string;
  readonly hash: string;
  readonly bytes: SharedArrayBuffer;
};

export type SharedFileReader = {
  readFile(path: string): string | undefined;
  has(path: string): boolean;
};
