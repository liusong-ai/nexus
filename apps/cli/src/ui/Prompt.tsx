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

const PROMPT_BG = "#1e2633";
const PROMPT_BORDER = "#2a3445";

export function SuggestionList({ suggestions, cursor, input }: SuggestionListProps): React.JSX.Element {
  if (suggestions.length === 0) return <></>;

  const cmdColWidth = Math.max(...suggestions.map((s) => s.cmd.length)) + 1;

  return (
    <Box width="100%" flexShrink={0} flexDirection="column" paddingX={2} overflow="hidden">
      {suggestions.map((s, i) => {
        const sel = i === cursor;
        const typed = input.toLowerCase();
        const rest = s.cmd.slice(typed.length);
        const isSkill = s.desc.startsWith("[skill]");

        return (
          <Box key={s.cmd} width="100%" gap={1} overflow="hidden">
            <Text color={sel ? theme.accent : theme.fgDim}>
              {sel ? glyphs.prompt : " "}
            </Text>

            <Box width={cmdColWidth} flexShrink={0}>
              <Text bold={sel} color={sel ? theme.accent : theme.fgMuted}>
                {typed}
              </Text>
              <Text bold={sel} color={sel ? theme.fg : theme.fgDim}>
                {rest}
              </Text>
            </Box>

            <Text color={isSkill ? theme.warn : sel ? theme.fgMuted : theme.fgDim} wrap="truncate">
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
    <Box width="100%" height={3} flexShrink={0} flexDirection="column" overflow="hidden">
      {submitting ? (
        <Box
          width="100%"
          height={3}
          flexShrink={0}
          borderStyle="single"
          borderColor={PROMPT_BORDER}
          backgroundColor={PROMPT_BG}
          overflow="hidden"
        >
          <Box width="100%" paddingX={1} backgroundColor={PROMPT_BG} overflow="hidden">
            <Text color={theme.fgDim}>◌ </Text>
            {mode && (
              <Text color={
                mode === "agent" ? theme.danger :
                mode === "plan"  ? theme.warn   :
                theme.accentDim
              }>[{mode}]</Text>
            )}
            <Text color={theme.fgDim} italic wrap="truncate">
              {" waiting…"}
            </Text>
          </Box>
        </Box>
      ) : (
        <Box
          width="100%"
          height={3}
          flexShrink={0}
          borderStyle="single"
          borderColor={PROMPT_BORDER}
          backgroundColor={PROMPT_BG}
          overflow="hidden"
        >
          <Box width="100%" paddingX={1} backgroundColor={PROMPT_BG} overflow="hidden">
            <Text color={theme.accent} bold>❯ </Text>
            {mode && (
              <Text color={
                mode === "agent" ? theme.danger :
                mode === "plan"  ? theme.warn   :
                theme.accent
              }>[{mode}]</Text>
            )}
            {activeSkill && <Text color={theme.warn}>[{activeSkill}]</Text>}
            <Text> </Text>

            {input ? (
              <Text color={theme.fg} wrap="truncate">
                {input}
              </Text>
            ) : (
              <Text color={theme.fgDim} wrap="truncate">
                {activeSkill ? "enter prompt for skill (Esc to cancel)" : "ask, plan, or type /"}
              </Text>
            )}

            <Text color={theme.accent}>▋</Text>
          </Box>
        </Box>
      )}
    </Box>
  );
}