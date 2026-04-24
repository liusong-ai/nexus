import { Box, Text } from "ink";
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
  if (level === "high") return "elevated";
  if (level === "critical") return "critical";
  if (level === "medium") return "moderate";
  return "low";
}

export function PermissionGate({ request }: Props): React.JSX.Element {
  const rc = riskColor(request.riskLevel);
  const rl = riskLabel(request.riskLevel);

  return (
    <Box flexDirection="column" alignItems="center" paddingY={1} paddingX={2}>
      <Box
        flexDirection="column"
        borderStyle="double"
        borderColor={rc}
        paddingX={2}
        paddingY={1}
        width={62}
      >
        <Box justifyContent="space-between" marginBottom={1}>
          <Text bold color={rc}>
            {glyphs.warn}  PERMISSION REQUIRED
          </Text>
          <Text color={theme.fgDim}>risk: {rl}</Text>
        </Box>

        <Box flexDirection="column" marginBottom={1}>
          <Text color={theme.fgMuted}>{request.toolName}</Text>
          <Box borderStyle="single" borderColor={theme.borderDim} paddingX={1} marginTop={1}>
            <Text bold color={theme.accent}>$ </Text>
            <Text color={theme.fg}>{request.summary}</Text>
          </Box>
        </Box>

        {request.scope.targets && request.scope.targets.length > 0 && (
          <Box marginBottom={1} gap={2}>
            <Text color={theme.fgDim}>targets:</Text>
            <Text color={theme.fgMuted}>{request.scope.targets.slice(0, 3).join(", ")}</Text>
          </Box>
        )}

        <Text color={theme.borderDim}>{"─ ".repeat(28)}</Text>

        <Box gap={2} marginTop={1} flexWrap="wrap">
          <Text color={theme.success}>[Y] allow once</Text>
          <Text color={theme.accent}>[T] task</Text>
          <Text color={theme.fg}>[S] session</Text>
          <Text color={theme.fg}>[W] workspace</Text>
          <Text color={theme.danger}>[N] deny</Text>
        </Box>
      </Box>
    </Box>
  );
}
