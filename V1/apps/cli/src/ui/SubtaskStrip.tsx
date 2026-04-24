import { Box, Text } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { SubtaskState } from "@nexus-v1/state-store";

type Props = {
  subtasks: readonly SubtaskState[];
};

function statusGlyph(status: SubtaskState["status"]): string {
  if (status === "running") return glyphs.streaming;
  if (status === "completed") return glyphs.ok;
  if (status === "failed") return glyphs.fail;
  return glyphs.assistant; // pending
}

function statusColor(status: SubtaskState["status"]): string {
  if (status === "running") return theme.accent;
  if (status === "completed") return theme.success;
  if (status === "failed") return theme.danger;
  return theme.fgDim;
}

export function SubtaskStrip({ subtasks }: Props): React.JSX.Element {
  if (subtasks.length === 0) return <></>;

  return (
    <Box flexDirection="column" paddingX={1}>
      <Box gap={1}>
        <Text color={theme.fgDim}>↳ sub-agents</Text>
      </Box>
      {subtasks.map((st) => (
        <Box key={st.id} gap={1}>
          <Text color={theme.borderDim}>│</Text>
          <Text color={statusColor(st.status)}>{statusGlyph(st.status)}</Text>
          <Text color={theme.fg}>{st.title.slice(0, 60)}</Text>
          {st.modelId !== undefined && (
            <Text color={theme.fgDim}>[{st.modelId.split("/").pop() ?? st.modelId}]</Text>
          )}
        </Box>
      ))}
    </Box>
  );
}
