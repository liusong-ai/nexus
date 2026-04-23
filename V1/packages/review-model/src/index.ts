import fs from "node:fs/promises";

export type ReviewChangeKind = "file_change" | "patch" | "snippet";

export type ReviewChange = {
  id: string;
  kind: ReviewChangeKind;
  path: string;
  isNewFile: boolean;
  insertions: number;
  deletions: number;
  diff?: string;
  beforeText?: string;
  afterText?: string;
  source?: "tool" | "agent" | "manual-import";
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

export type ReviewAction = "applied" | "reverted";

export type ReviewActionResult = {
  reviewId: string;
  action: ReviewAction;
  itemIds: string[];
  selectedCount: number;
  changed: number;
  affectedPaths: string[];
  skipped: {
    itemId: string;
    reason: string;
  }[];
};

export type ReviewActionOptions = {
  itemIds?: string[];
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

function pickReviewItems(group: ReviewGroup, options?: ReviewActionOptions): ReviewChange[] {
  if (!options?.itemIds || options.itemIds.length === 0) {
    return group.items;
  }
  const wanted = new Set(options.itemIds);
  return group.items.filter((item) => wanted.has(item.id));
}

export function previewReviewGroup(group: ReviewGroup): string {
  if (group.items.length === 0) {
    return "No pending review changes.";
  }
  const filesLabel = `${group.summary.filesChanged} file(s)`;
  const statLabel = `+${group.summary.insertions} -${group.summary.deletions}`;
  return `${filesLabel} · ${statLabel}`;
}

export function previewReviewItem(item: ReviewChange): string {
  const statLabel = `+${item.insertions} -${item.deletions}`;
  const kindLabel = item.kind === "file_change" ? "file" : item.kind;
  const diffPreview = item.diff?.split(/\r?\n/).slice(0, 4).join("\n");
  return [item.path, `${kindLabel} · ${statLabel}`, diffPreview].filter(Boolean).join("\n");
}

export async function applyReviewGroup(
  group: ReviewGroup,
  options?: ReviewActionOptions,
): Promise<ReviewActionResult> {
  const items = pickReviewItems(group, options);
  const skipped: ReviewActionResult["skipped"] = [];
  let changed = 0;

  for (const item of items) {
    if (item.kind === "file_change") {
      if (item.afterText !== undefined) {
        await fs.writeFile(item.path, item.afterText, "utf8");
      }
      changed += 1;
      continue;
    }

    skipped.push({
      itemId: item.id,
      reason: `Apply is not implemented yet for review kind '${item.kind}'.`
    });
  }

  return {
    reviewId: group.reviewId,
    action: "applied",
    itemIds: items.map((item) => item.id),
    selectedCount: items.length,
    changed,
    affectedPaths: items.map((item) => item.path),
    skipped
  };
}

export async function revertReviewGroup(
  group: ReviewGroup,
  options?: ReviewActionOptions,
): Promise<ReviewActionResult> {
  const items = pickReviewItems(group, options);
  const skipped: ReviewActionResult["skipped"] = [];
  let changed = 0;

  for (const item of items) {
    if (item.kind !== "file_change") {
      skipped.push({
        itemId: item.id,
        reason: `Revert is not implemented yet for review kind '${item.kind}'.`
      });
      continue;
    }

    if (!item.isNewFile) {
      if (item.beforeText === undefined) {
        skipped.push({
          itemId: item.id,
          reason: "Existing-file revert requires captured pre-change content."
        });
        continue;
      }
      try {
        await fs.writeFile(item.path, item.beforeText, "utf8");
        changed += 1;
      } catch (error) {
        skipped.push({
          itemId: item.id,
          reason: error instanceof Error ? error.message : "Unknown filesystem error."
        });
      }
      continue;
    }

    try {
      await fs.rm(item.path, { force: true });
      changed += 1;
    } catch (error) {
      skipped.push({
        itemId: item.id,
        reason: error instanceof Error ? error.message : "Unknown filesystem error."
      });
    }
  }

  return {
    reviewId: group.reviewId,
    action: "reverted",
    itemIds: items.map((item) => item.id),
    selectedCount: items.length,
    changed,
    affectedPaths: items.map((item) => item.path),
    skipped
  };
}
