import { Box, Text } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { AppState } from "@nexus-v1/state-store";

type Props = {
  state: AppState;
  modelId?: string;
  version?: string;
  mode?: string;
  cwd?: string;
};

function formatWorkspacePath(input?: string): string {
  if (!input) return "~";

  const normalized = input.replace(/\\/g, "/").replace(/\/+$/, "");
  const parts = normalized.split("/").filter(Boolean);

  if (normalized.startsWith("/Users/") && parts.length >= 3) {
    return `~/${parts.slice(-2).join("/")}`;
  }

  if (normalized.startsWith("/home/") && parts.length >= 3) {
    return `~/${parts.slice(-2).join("/")}`;
  }

  if (normalized.startsWith("~")) {
    const homeParts = normalized.split("/").filter(Boolean);
    if (homeParts.length <= 3) return normalized;
    return `~/${homeParts.slice(-2).join("/")}`;
  }

  if (parts.length <= 2) return normalized || "~";

  return `…/${parts.slice(-2).join("/")}`;
}

export function TopBar({
  state,
  modelId,
  version = "1.0.0",
  mode,
  cwd,
}: Props): React.JSX.Element {
  const workspaceRoot = state.session.workspaceRoot || cwd || ".";
  const projectLabel = formatWorkspacePath(workspaceRoot);

  const sessionLabel = state.session.id
    ? state.session.id.slice(0, 12)
    : "no session";

  const taskStatus = state.task.lifecycle;

  const statusColor =
    taskStatus === "completed" ? theme.success
    : taskStatus === "failed" ? theme.danger
    : taskStatus === "acting" ||
      taskStatus === "editing" ||
      taskStatus === "planning" ||
      taskStatus === "classifying" ? theme.accent
    : taskStatus === "waiting_approval" ? theme.warn
    : theme.fgDim;

  return (
    <Box flexDirection="column">
      <Box paddingX={1} justifyContent="space-between">
        <Box gap={2} overflow="hidden">
          <Text bold color={theme.accent}>NEXUS</Text>
          <Text color={theme.fgDim}>v{version}</Text>
          <Text color={theme.fgMuted} wrap="truncate">{projectLabel}</Text>
          <Text color={theme.fgMuted}>{glyphs.branch} main</Text>
          {mode && (
            <Text color={
              mode === "agent" ? theme.danger :
              mode === "plan"  ? theme.warn   :
              theme.accentDim
            }>
              {mode}
            </Text>
          )}
        </Box>

        <Box gap={2} flexShrink={0}>
          {modelId && (
            <Text>
              <Text color={theme.fgDim}>model </Text>
              <Text color={theme.accent}>{modelId.split("/").pop()}</Text>
            </Text>
          )}

          {taskStatus && <Text color={statusColor}>{taskStatus}</Text>}
          <Text color={theme.fgDim}>{sessionLabel}</Text>
        </Box>
      </Box>

      <Text color={theme.border} wrap="truncate">
        {"─".repeat(500)}
      </Text>
    </Box>
  );
}