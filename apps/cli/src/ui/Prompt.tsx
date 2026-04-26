import { Box, Text } from "ink";
import React from "react";
import { theme, glyphs } from "@nexus-v1/design-system";

type Suggestion = { cmd: string; desc: string };

type Props = {
  input: string;
  submitting: boolean;
  suggestions?: Suggestion[];
  suggestionCursor?: number;
  activeSkill?: string | undefined;
};

export function Prompt({ input, submitting, suggestions = [], suggestionCursor = 0, activeSkill }: Props): React.JSX.Element {
  const cmdColWidth = suggestions.length > 0
    ? Math.max(...suggestions.map((s) => s.cmd.length)) + 1
    : 18;

  return (
    <Box flexDirection="column">
      {/* Suggestion list — floats above the input line */}
      {suggestions.length > 0 && (
        <Box flexDirection="column" paddingX={1} marginBottom={0}>
          {suggestions.map((s, i) => {
            const sel = i === suggestionCursor;
            const typed = input.toLowerCase();
            const rest = s.cmd.slice(typed.length);
            const isSkill = s.desc.startsWith("[skill]");
            return (
              <Box key={s.cmd} gap={1}>
                <Text color={sel ? theme.accent : theme.fgDim}>
                  {sel ? glyphs.prompt : " "}
                </Text>
                <Box width={cmdColWidth}>
                  <Text bold={sel} color={sel ? theme.accent : theme.fgMuted}>
                    {typed}
                  </Text>
                  <Text bold={sel} color={sel ? theme.fg : theme.fgDim}>
                    {rest}
                  </Text>
                </Box>
                <Text color={isSkill ? theme.warn : (sel ? theme.fgMuted : theme.fgDim)}>
                  {s.desc}
                </Text>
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
          {activeSkill && (
            <Text color={theme.warn}>[{activeSkill}] </Text>
          )}
          {input ? (
            <Text color={theme.fg}>{input}</Text>
          ) : (
            <Text color={theme.fgDim}>{activeSkill ? "enter prompt for skill (Esc to cancel)" : "ask, plan, agent, or type /"}</Text>
          )}
          <Text color={theme.accent}>▋</Text>
        </Box>
      )}
    </Box>
  );
}
