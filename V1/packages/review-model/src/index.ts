export type ReviewChangeKind = "file_change" | "patch" | "snippet";

export type ReviewChange = {
  id: string;
  kind: ReviewChangeKind;
  path: string;
  isNewFile: boolean;
  insertions: number;
  deletions: number;
  diff?: string;
};
