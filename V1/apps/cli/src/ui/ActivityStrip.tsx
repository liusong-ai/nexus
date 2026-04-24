import { Box, Text } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";
import type { ActivityEntry } from "@nexus-v1/state-store";
import { useSpinner } from "./hooks.js";

type Props = {
  entries: readonly ActivityEntry[];
  submitting?: boolean;
  maxVisible?: number;
};

function entryColor(kind: ActivityEntry["kind"]): string {
  if (kind === "error") return theme.danger;
  if (kind === "tool") return theme.accent;
  if (kind === "task") return theme.warn;
  return theme.fgDim;
}

function ActivityRow({ entry, active }: { entry: ActivityEntry; active: boolean }): React.JSX.Element {
  const spinner = useSpinner(active);
  const color = entryColor(entry.kind);
  return (
    <Box gap={1}>
      <Text color={theme.borderDim}>│</Text>
      {active && <Text color={color}>{spinner}</Text>}
      <Text color={color}>{entry.text.slice(0, 100)}</Text>
    </Box>
  );
}

export function ActivityStrip({ entries, submitting = false, maxVisible = 2 }: Props): React.JSX.Element {
  const visible = entries.slice(-maxVisible);
  if (visible.length === 0) return <></>;

  return (
    <Box flexDirection="column" paddingX={1}>
      {visible.map((entry, i) => {
        const isLast = i === visible.length - 1;
        return (
          <ActivityRow key={i} entry={entry} active={submitting && isLast} />
        );
      })}
    </Box>
  );
}
