import { Box, Text } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";
import type { ActivityEntry } from "@nexus-v1/state-store";

type Props = {
  entries: readonly ActivityEntry[];
  maxVisible?: number;
};

function entryColor(kind: ActivityEntry["kind"]): string {
  if (kind === "error") return theme.danger;
  if (kind === "tool") return theme.accent;
  if (kind === "task") return theme.warn;
  return theme.fgDim;
}

export function ActivityStrip({ entries, maxVisible = 2 }: Props): React.JSX.Element {
  const visible = entries.slice(-maxVisible);

  if (visible.length === 0) return <></>;

  return (
    <Box flexDirection="column" paddingX={1}>
      {visible.map((entry, i) => (
        <Box key={i} gap={1}>
          <Text color={theme.borderDim}>│</Text>
          <Text color={entryColor(entry.kind)}>{entry.text.slice(0, 100)}</Text>
        </Box>
      ))}
    </Box>
  );
}
