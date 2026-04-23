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

export type ReviewGroup = {
  reviewId: string;
  taskId: string;
  items: ReviewChange[];
  summary: {
    filesChanged: number;
    insertions: number;
    deletions: number;
  };
};

export function summarizeReviewGroup(reviewId: string, taskId: string, items: ReviewChange[]): ReviewGroup {
  return {
    reviewId,
    taskId,
    items,
    summary: {
      filesChanged: items.length,
      insertions: items.reduce((sum, item) => sum + item.insertions, 0),
      deletions: items.reduce((sum, item) => sum + item.deletions, 0)
    }
  };
}
