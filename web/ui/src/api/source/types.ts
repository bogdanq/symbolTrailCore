export const SOURCE_PAGE_SIZE = 200;

export type SourceSlice = {
  absPath: string;
  text: string;
  startLine: number;
  endLine?: number;
  totalLines?: number;
  nextStart?: number | null;
};

export type SourceSliceOpts = {
  line?: number;
  span?: "full";
  start?: number;
  count?: number;
};
