import { Box, Text } from "ink";
import React from "react";
import { theme, glyphs } from "@nexus-v1/design-system";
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

function entryIcon(kind: ActivityEntry["kind"]): string {
  if (kind === "error") return glyphs.fail;
  if (kind === "tool") return glyphs.search;
  if (kind === "task") return glyphs.section;
  return "·";
}

function normalizeActivityText(text: string): string {
  return text
    .replace(/^tool\.call\s*/i, "")
    .replace(/^tool\.result\s*/i, "")
    .replace(/^task\.state\s*/i, "")
    .replace(/^acting\s*·\s*/i, "")
    .replace(/^thinking\s*·\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function ActivityRow({
  entry,
  active,
}: {
  entry: ActivityEntry;
  active: boolean;
}): React.JSX.Element {
  const spinner = useSpinner(active);
  const color = entryColor(entry.kind);
  const icon = active ? spinner : entryIcon(entry.kind);
  const text = normalizeActivityText(entry.text);

  return (
    <Box width="100%" height={1} gap={1} overflow="hidden">
      <Text color={theme.borderDim}>│</Text>
      <Text color={color}>{icon}</Text>
      <Text color={color} wrap="truncate">
        {text.slice(0, 140)}
      </Text>
    </Box>
  );
}

export function ActivityStrip({
  entries,
  submitting = false,
  maxVisible = 2,
}: Props): React.JSX.Element {
  const visible = entries.slice(-maxVisible);
  if (visible.length === 0) return <></>;

  return (
    <Box
      width="100%"
      height={Math.max(1, maxVisible)}
      flexShrink={0}
      flexDirection="column"
      paddingX={1}
      overflow="hidden"
    >
      {visible.map((entry, i) => {
        const isLast = i === visible.length - 1;

        return (
          <ActivityRow
            key={`${entry.kind}-${i}-${entry.text}`}
            entry={entry}
            active={submitting && isLast}
          />
        );
      })}
    </Box>
  );
}