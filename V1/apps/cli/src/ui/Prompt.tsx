import { Box, Text } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { QueryMode } from "../App.js";

type Props = {
  input: string;
  submitting: boolean;
  mode?: QueryMode;
};

const modeColors: Record<QueryMode, string> = {
  chat: theme.accent,
  plan: theme.warn,
  agent: theme.success,
};

export function Prompt({ input, submitting, mode = "chat" }: Props): React.JSX.Element {
  if (submitting) {
    return (
      <Box paddingX={1} paddingY={0}>
        <Text color={theme.fgMuted}>{glyphs.streaming} </Text>
        <Text color={theme.fgMuted} italic>streaming…  </Text>
        <Text color={theme.fgDim}>esc to interrupt</Text>
      </Box>
    );
  }

  const modeColor = modeColors[mode];

  return (
    <Box borderStyle="round" borderColor={theme.border} paddingX={1} marginX={0}>
      <Text color={modeColor} bold>[{mode}] </Text>
      <Text bold color={modeColor}>{glyphs.prompt} </Text>
      {input ? (
        <Text color={theme.fg}>{input}</Text>
      ) : (
        <Text color={theme.fgDim}>ask, plan, or type /plan /agent /help</Text>
      )}
      <Text color={modeColor}>{glyphs.cursor}</Text>
    </Box>
  );
}
