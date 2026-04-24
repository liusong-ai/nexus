import { Box, Text } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";

const SECTIONS: Array<{ title: string; rows: [string, string][] }> = [
  {
    title: "Slash Commands",
    rows: [
      ["/chat",  "Switch to chat mode — plain conversation"],
      ["/plan",  "Switch to plan mode — planning & analysis"],
      ["/agent", "Switch to agent mode — multi-round tool use (max 8 rounds)"],
      ["/clear", "Clear session and reset to idle screen"],
      ["/help",  "Show this help (any key to dismiss)"],
    ],
  },
  {
    title: "Approval  (Y / T / S / W / N)",
    rows: [
      ["Y", "Allow this tool call once"],
      ["T", "Allow for the current task"],
      ["S", "Allow for this session"],
      ["W", "Allow for this workspace (persists across tasks)"],
      ["N", "Deny this tool call"],
    ],
  },
  {
    title: "Review  (j / k / a / r / A / R)",
    rows: [
      ["j  /  ↓", "Move to next changed file"],
      ["k  /  ↑", "Move to previous changed file"],
      ["a",       "Apply selected file change"],
      ["r",       "Revert selected file change"],
      ["A",       "Apply all pending changes"],
      ["R",       "Revert all pending changes"],
    ],
  },
  {
    title: "Global",
    rows: [
      ["Ctrl + C", "Exit Nexus"],
    ],
  },
];

export function HelpPane(): React.JSX.Element {
  return (
    <Box flexDirection="column" paddingX={2} paddingY={1} gap={1}>
      <Text color={theme.accent} bold>Nexus V1 — Keyboard Reference</Text>

      {SECTIONS.map((section) => (
        <Box key={section.title} flexDirection="column">
          <Text color={theme.warn}>{section.title}</Text>
          {section.rows.map(([key, desc]) => (
            <Box key={key} gap={2}>
              <Text color={theme.fg} bold>{key.padEnd(20)}</Text>
              <Text color={theme.fgMuted}>{desc}</Text>
            </Box>
          ))}
        </Box>
      ))}

      <Box marginTop={1}>
        <Text color={theme.fgDim}>Press any key to dismiss.</Text>
      </Box>
    </Box>
  );
}
