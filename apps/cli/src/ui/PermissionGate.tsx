import { Box, Text, useStdout } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { PermissionRequestPayload } from "@nexus-v1/event-protocol";

type Props = {
  request: PermissionRequestPayload;
};

function riskColor(level: string): string {
  if (level === "high" || level === "critical") return theme.danger;
  if (level === "medium") return theme.warn;
  return theme.fgMuted;
}

function riskLabel(level: string): string {
  if (level === "critical") return "critical";
  if (level === "high") return "elevated";
  if (level === "medium") return "moderate";
  return "low";
}

function truncate(text: string, maxLen: number): string {
  const safe = Math.max(12, maxLen);
  if (text.length <= safe) return text;
  return text.slice(0, safe - 1) + "…";
}

function RiskNotes({ request }: { request: PermissionRequestPayload }): React.JSX.Element {
  const targets = request.scope.targets ?? [];

  return (
    <Box flexDirection="column" marginTop={1}>
      <Box gap={2}>
        <Text color={theme.fgDim}>tool</Text>
        <Text color={theme.accent}>{request.toolName}</Text>
      </Box>

      {targets.length > 0 && (
        <Box gap={2}>
          <Text color={theme.fgDim}>targets</Text>
          <Text color={theme.fgMuted} wrap="truncate">
            {targets.slice(0, 3).join(", ")}
            {targets.length > 3 ? `, +${targets.length - 3} more` : ""}
          </Text>
        </Box>
      )}

      <Box gap={2}>
        <Text color={theme.fgDim}>reverse</Text>
        <Text color={theme.warn}>review required before applying changes</Text>
      </Box>
    </Box>
  );
}

export function PermissionGate({ request }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const cols = stdout.columns ?? 80;

  const rc = riskColor(request.riskLevel);
  const rl = riskLabel(request.riskLevel);

  const modalWidth = Math.min(72, Math.max(56, cols - 12));
  const commandWidth = Math.max(24, modalWidth - 10);

  return (
    <Box
      width="100%"
      height="100%"
      flexDirection="column"
      justifyContent="center"
      alignItems="center"
      overflow="hidden"
    >
      <Box
        width={modalWidth}
        flexDirection="column"
        borderStyle="double"
        borderColor={rc}
        paddingX={2}
        paddingY={1}
        overflow="hidden"
      >
        <Box justifyContent="space-between" marginBottom={1}>
          <Box gap={1}>
            <Text bold color={rc}>{glyphs.warn}</Text>
            <Text bold color={rc}>PERMISSION REQUIRED</Text>
          </Box>

          <Text color={theme.fgDim}>risk: {rl}</Text>
        </Box>

        <Box marginBottom={1} gap={1}>
          <Text color={rc}>{glyphs.warn}</Text>
          <Text bold color={theme.fg}>
            Nexus wants to run a tool that can modify your workspace.
          </Text>
        </Box>

        <RiskNotes request={request} />

        <Box
          marginTop={1}
          marginBottom={1}
          borderStyle="single"
          borderColor={theme.borderDim}
          paddingX={1}
          width={commandWidth}
          overflow="hidden"
        >
          <Text bold color={theme.accent}>$ </Text>
          <Text color={theme.fg} wrap="truncate">
            {truncate(request.summary, commandWidth - 4)}
          </Text>
        </Box>

        <Text color={theme.borderDim}>
          {"─".repeat(Math.max(20, modalWidth - 6))}
        </Text>

        <Box marginTop={1} gap={1} flexWrap="wrap">
          <Text color={theme.success}>[Y] allow once</Text>
          <Text color={theme.accent}>[T] allow task</Text>
          <Text color={theme.accent}>[S] allow session</Text>
          <Text color={theme.fgMuted}>[W] workspace</Text>
        </Box>

        <Box marginTop={1}>
          <Text color={theme.danger}>[N] deny</Text>
        </Box>
      </Box>
    </Box>
  );
}