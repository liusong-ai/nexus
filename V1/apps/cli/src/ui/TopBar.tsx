import { Box, Text, useStdout } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { AppState } from "@nexus-v1/state-store";

type Props = {
  state: AppState;
  modelId?: string;
  version?: string;
  mode?: string;
};

export function TopBar({ state, modelId, version = "1.0.0", mode }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const width = stdout.columns ?? 80;

  const projectLabel = state.session.workspaceRoot
    ? `~/${state.session.workspaceRoot.split("/").slice(-2).join("/")}`
    : "~/nexus";

  const sessionLabel = state.session.id
    ? state.session.id.slice(0, 12)
    : "no session";

  const taskStatus = state.task.lifecycle;
  const statusColor =
    taskStatus === "completed" ? theme.success
    : taskStatus === "failed" ? theme.danger
    : taskStatus === "acting" || taskStatus === "editing" || taskStatus === "planning" || taskStatus === "classifying" ? theme.accent
    : taskStatus === "waiting_approval" ? theme.warn
    : theme.fgDim;

  return (
    <Box flexDirection="column">
      <Box paddingX={1} justifyContent="space-between">
        <Box gap={2}>
          <Text bold color={theme.accent}>NEXUS</Text>
          <Text color={theme.fgDim}>v{version}</Text>
          <Text color={theme.fgMuted}>{projectLabel}</Text>
          <Text color={theme.fgMuted}>{glyphs.branch} main</Text>
        </Box>
        <Box gap={2}>
          {mode && <Text color={theme.accent}>[{mode}]</Text>}
          {modelId && <Text color={theme.fgMuted}>model {modelId.split("/").pop()}</Text>}
          {taskStatus && <Text color={statusColor}>{taskStatus}</Text>}
          <Text color={theme.fgDim}>{sessionLabel}</Text>
        </Box>
      </Box>
      <Text color={theme.border}>{"─".repeat(width)}</Text>
    </Box>
  );
}
