import { Box, Text } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";

type Props = {
  input: string;
  submitting: boolean;
};

export function Prompt({ input, submitting }: Props): React.JSX.Element {
  if (submitting) {
    return (
      <Box paddingX={1} paddingY={0}>
        <Text color={theme.fgDim}>❯ </Text>
        <Text color={theme.fgDim} italic>waiting…</Text>
      </Box>
    );
  }

  return (
    <Box paddingX={1} paddingY={0}>
      <Text color={theme.accent} bold>❯ </Text>
      {input ? (
        <Text color={theme.fg}>{input}</Text>
      ) : (
        <Text color={theme.fgDim}>ask, plan, agent, or type /</Text>
      )}
      <Text color={theme.accent}>▋</Text>
    </Box>
  );
}
