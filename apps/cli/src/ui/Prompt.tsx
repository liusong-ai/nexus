import { Box, Text } from "ink";
import React from "react";
import { theme, glyphs } from "@nexus-v1/design-system";

export type Suggestion = { cmd: string; desc: string };

type Props = {
  input: string;
  submitting: boolean;
  activeSkill?: string | undefined;
  mode?: string | undefined;
};

type SuggestionListProps = {
  suggestions: Suggestion[];
  cursor: number;
  input: string;
};

export function SuggestionList({ suggestions, cursor, input }: SuggestionListProps): React.JSX.Element {
  if (suggestions.length === 0) return <></>;
  const cmdColWidth = Math.max(...suggestions.map((s) => s.cmd.length)) + 1;
  return (
    <Box flexDirection="column" paddingX={2}>
      {suggestions.map((s, i) => {
        const sel = i === cursor;
        const typed = input.toLowerCase();
        const rest = s.cmd.slice(typed.length);
        const isSkill = s.desc.startsWith("[skill]");
        return (
          <Box key={s.cmd} gap={1}>
            <Text color={sel ? theme.accent : theme.fgDim}>
              {sel ? glyphs.prompt : " "}
            </Text>
            <Box width={cmdColWidth}>
              <Text bold={sel} color={sel ? theme.accent : theme.fgMuted}>{typed}</Text>
              <Text bold={sel} color={sel ? theme.fg : theme.fgDim}>{rest}</Text>
            </Box>
            <Text color={isSkill ? theme.warn : sel ? theme.fgMuted : theme.fgDim}>
              {s.desc}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}

export function Prompt({ input, submitting, activeSkill, mode }: Props): React.JSX.Element {
  return (
    <Box flexDirection="column">
      {/* Input line — full-width bordered box matching design */}
      {submitting ? (
        <Box borderStyle="single" borderColor={theme.border}>
          <Box paddingX={1}>
            <Text color={theme.fgDim}>◌ </Text>
            {mode && <Text color={theme.accentDim}>[{mode}]</Text>}
            <Text color={theme.fgDim} italic> waiting…</Text>
          </Box>
        </Box>
      ) : (
        <Box borderStyle="single" borderColor={theme.border}>
          <Box paddingX={1}>
            <Text color={theme.accent} bold>❯ </Text>
            {mode && <Text color={theme.accent}>[{mode}]</Text>}
            {activeSkill && <Text color={theme.warn}>[{activeSkill}]</Text>}
            <Text> </Text>
            {input ? (
              <Text color={theme.fg}>{input}</Text>
            ) : (
              <Text color={theme.fgDim}>{activeSkill ? "enter prompt for skill (Esc to cancel)" : "ask, plan, or type /"}</Text>
            )}
            <Text color={theme.accent}>▋</Text>
          </Box>
        </Box>
      )}
    </Box>
  );
}
