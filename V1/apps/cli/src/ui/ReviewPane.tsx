import { Box, Text, useStdout } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";
import type { ReviewChange } from "@nexus-v1/review-model";
import type { ReviewState } from "@nexus-v1/state-store";

type Props = {
  review: ReviewState;
  scrollOffset: number;
};

function DiffLine({ line }: { line: string }): React.JSX.Element {
  if (line.startsWith("+") && !line.startsWith("+++")) {
    return (
      <Box>
        <Text color={theme.addition}>{line}</Text>
      </Box>
    );
  }
  if (line.startsWith("-") && !line.startsWith("---")) {
    return (
      <Box>
        <Text color={theme.deletion}>{line}</Text>
      </Box>
    );
  }
  if (line.startsWith("@@")) {
    return (
      <Box>
        <Text color={theme.accentDim}>{line}</Text>
      </Box>
    );
  }
  if (line.startsWith("+++") || line.startsWith("---")) {
    return (
      <Box>
        <Text color={theme.fgMuted}>{line}</Text>
      </Box>
    );
  }
  return (
    <Box>
      <Text color={theme.fgMuted}>{line}</Text>
    </Box>
  );
}

function getDiffLines(item: ReviewChange): string[] {
  if (item.diff) {
    return item.diff.split("\n");
  }
  if (item.afterText !== undefined) {
    // No unified diff stored — show after-text with + prefix
    return item.afterText.split("\n").map((l) => `+${l}`);
  }
  return ["(no diff available)"];
}

export function ReviewPane({ review, scrollOffset }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const termRows = (stdout?.rows ?? 30);

  const { active, selectedItemId } = review;
  if (!active) return <></>;

  const items = active.items;
  const selectedItem = items.find((item) => item.id === selectedItemId) ?? items[0];
  const currentIndex = items.findIndex((item) => item.id === selectedItem?.id);

  const diffLines = selectedItem ? getDiffLines(selectedItem) : [];
  const totalLines = diffLines.length;

  // Reserve rows: 3 header + 1 file list per file (up to 4) + 2 footer + 2 padding
  const fileListRows = Math.min(items.length, 4);
  const reservedRows = 4 + fileListRows + 3;
  const visibleDiffRows = Math.max(4, termRows - reservedRows);

  const clampedOffset = Math.min(scrollOffset, Math.max(0, totalLines - visibleDiffRows));
  const visibleLines = diffLines.slice(clampedOffset, clampedOffset + visibleDiffRows);

  const scrollPct = totalLines > visibleDiffRows
    ? Math.round((clampedOffset / (totalLines - visibleDiffRows)) * 100)
    : 100;

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.warn} marginX={1} paddingX={1} flexGrow={1}>
      {/* Header */}
      <Box justifyContent="space-between" marginBottom={0}>
        <Box gap={2}>
          <Text bold color={theme.warn}>REVIEW</Text>
          <Text color={theme.fg}>
            {items.length} file{items.length !== 1 ? "s" : ""}
          </Text>
          {selectedItem && (
            <Text color={theme.fgMuted}>
              +{selectedItem.insertions} −{selectedItem.deletions}
            </Text>
          )}
        </Box>
        <Text color={theme.fgDim}>
          {currentIndex + 1}/{items.length}
          {totalLines > visibleDiffRows ? ` · ${scrollPct}%` : ""}
        </Text>
      </Box>

      {/* File list */}
      <Box flexDirection="column" marginBottom={1}>
        {items.slice(0, 4).map((item) => {
          const selected = item.id === selectedItem?.id;
          return (
            <Box key={item.id} gap={1}>
              <Text color={selected ? theme.accent : theme.fgDim}>{selected ? "›" : " "}</Text>
              <Text color={selected ? theme.fg : theme.fgMuted}>
                {item.path.split("/").slice(-2).join("/")}
              </Text>
              <Text color={theme.fgDim}>+{item.insertions} −{item.deletions}</Text>
            </Box>
          );
        })}
        {items.length > 4 && (
          <Text color={theme.fgDim}>  ··· {items.length - 4} more files</Text>
        )}
      </Box>

      {/* Diff view */}
      <Box flexDirection="column" borderStyle="single" borderColor={theme.borderDim} paddingX={1} flexGrow={1}>
        {selectedItem && (
          <Box marginBottom={0}>
            <Text color={theme.fgDim}>{selectedItem.path}</Text>
          </Box>
        )}
        {visibleLines.map((line, i) => (
          <DiffLine key={clampedOffset + i} line={line} />
        ))}
        {totalLines > visibleDiffRows && clampedOffset + visibleDiffRows < totalLines && (
          <Text color={theme.fgDim}>··· {totalLines - clampedOffset - visibleDiffRows} more lines (j to scroll) ···</Text>
        )}
      </Box>

      {/* Footer */}
      <Box marginTop={1} gap={2}>
        <Text color={theme.fgDim}>j/k scroll</Text>
        <Text color={theme.fgDim}>[/] file</Text>
        <Text color={theme.fgDim}>a/r selected</Text>
        <Text color={theme.fgDim}>A/R all</Text>
      </Box>
    </Box>
  );
}
