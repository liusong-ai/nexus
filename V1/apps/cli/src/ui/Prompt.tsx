import { Box, Text } from "ink";
import React from "react";
import { theme, glyphs } from "@nexus-v1/design-system";

type Suggestion = { cmd: string; desc: string };

type Props = {
  input: string;
  submitting: boolean;
  suggestions?: Suggestion[];
  suggestionCursor?: number;
};

export function Prompt({ input, submitting, suggestions = [], suggestionCursor = 0 }: Props): React.JSX.Element {
  return (
    <Box flexDirection="column">
      {/* Suggestion list — floats above the input line */}
      {suggestions.length > 0 && (
        <Box flexDirection="column" paddingX={1} marginBottom={0}>
          {suggestions.map((s, i) => {
            const sel = i === suggestionCursor;
            // Bold the typed prefix, dim the remainder
            const typed = input.toLowerCase();
            const rest = s.cmd.slice(typed.length);
            return (
              <Box key={s.cmd} gap={1}>
                <Text color={sel ? theme.accent : theme.fgDim}>
                  {sel ? glyphs.prompt : " "}
                </Text>
                <Box width={12}>
                  <Text bold={sel} color={sel ? theme.accent : theme.fgMuted}>
                    {typed}
                  </Text>
                  <Text bold={sel} color={sel ? theme.fg : theme.fgDim}>
                    {rest}
                  </Text>
                </Box>
                <Text color={sel ? theme.fgMuted : theme.fgDim}>{s.desc}</Text>
              </Box>
            );
          })}
        </Box>
      )}

      {/* Input line */}
      {submitting ? (
        <Box paddingX={1} paddingY={0}>
          <Text color={theme.fgDim}>❯ </Text>
          <Text color={theme.fgDim} italic>waiting…</Text>
        </Box>
      ) : (
        <Box paddingX={1} paddingY={0}>
          <Text color={theme.accent} bold>❯ </Text>
          {input ? (
            <Text color={theme.fg}>{input}</Text>
          ) : (
            <Text color={theme.fgDim}>ask, plan, agent, or type /</Text>
          )}
          <Text color={theme.accent}>▋</Text>
        </Box>
      )}
    </Box>
  );
}
