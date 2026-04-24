import { Box, Text } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";
import { previewReviewItem } from "@nexus-v1/review-model";
import type { ReviewState } from "@nexus-v1/state-store";

type Props = {
  review: ReviewState;
};

function DiffLine({ line }: { line: string }): React.JSX.Element {
  if (line.startsWith("+")) {
    return (
      <Box>
        <Text color={theme.addition}>{line.slice(0, 100)}</Text>
      </Box>
    );
  }
  if (line.startsWith("-")) {
    return (
      <Box>
        <Text color={theme.deletion}>{line.slice(0, 100)}</Text>
      </Box>
    );
  }
  if (line.startsWith("@@")) {
    return (
      <Box>
        <Text color={theme.accentDim}>{line.slice(0, 80)}</Text>
      </Box>
    );
  }
  return (
    <Box>
      <Text color={theme.fgMuted}>{line.slice(0, 100)}</Text>
    </Box>
  );
}

export function ReviewPane({ review }: Props): React.JSX.Element {
  const { active, selectedItemId } = review;

  if (!active) return <></>;

  const items = active.items;
  const selectedItem = items.find((item) => item.id === selectedItemId) ?? items[0];
  const currentIndex = items.findIndex((item) => item.id === selectedItem?.id);
  const preview = selectedItem ? previewReviewItem(selectedItem) : null;
  const previewLines = preview ? preview.split("\n").slice(0, 12) : [];

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.warn} marginX={1} paddingX={1} paddingY={0}>
      {/* Header */}
      <Box justifyContent="space-between" marginBottom={1}>
        <Box gap={2}>
          <Text color={theme.warn}>[pending]</Text>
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
          {currentIndex + 1} of {items.length}
        </Text>
      </Box>

      {/* File list */}
      <Box flexDirection="column" marginBottom={1}>
        {items.slice(0, 5).map((item) => (
          <Box key={item.id} gap={1}>
            <Text color={item.id === selectedItem?.id ? theme.accent : theme.fgDim}>
              {item.id === selectedItem?.id ? "›" : " "}
            </Text>
            <Text color={item.id === selectedItem?.id ? theme.fg : theme.fgMuted}>
              {item.path.split("/").slice(-2).join("/")}
            </Text>
            <Text color={theme.fgDim}>
              +{item.insertions} −{item.deletions}
            </Text>
          </Box>
        ))}
      </Box>

      {/* Diff preview */}
      {previewLines.length > 0 && (
        <Box flexDirection="column" borderStyle="single" borderColor={theme.borderDim} paddingX={1}>
          {previewLines.map((line, i) => (
            <DiffLine key={i} line={line} />
          ))}
        </Box>
      )}

      <Box marginTop={1}>
        <Text color={theme.fgDim}>j/k select · a/r selected · A/R all</Text>
      </Box>
    </Box>
  );
}
