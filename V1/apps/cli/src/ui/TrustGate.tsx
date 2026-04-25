import { Box, Text, useApp, useInput } from "ink";
import React, { useState } from "react";
import { theme, glyphs } from "@nexus-v1/design-system";

type Choice = "session" | "permanent" | "exit";

const CHOICES: Array<{ id: Choice; label: string }> = [
  { id: "permanent", label: "Trust permanently (save to config)" },
  { id: "session",   label: "Yes, trust this workspace (this session only)" },
  { id: "exit",      label: "No, exit" },
];

type Props = {
  cwd: string;
  onDecision(choice: Choice): void;
};

export function TrustGate({ cwd, onDecision }: Props): React.JSX.Element {
  const { exit } = useApp();
  const [cursor, setCursor] = useState(0);

  useInput((_value, key) => {
    if (key.ctrl && _value === "c") { exit(); return; }
    if (key.upArrow)   { setCursor((c) => (c - 1 + CHOICES.length) % CHOICES.length); return; }
    if (key.downArrow) { setCursor((c) => (c + 1) % CHOICES.length); return; }
    if (key.escape)    { onDecision("exit"); return; }
    if (key.return) {
      const choice = CHOICES[cursor];
      if (choice) onDecision(choice.id);
    }
  });

  return (
    <Box flexDirection="column" paddingX={2} paddingY={1} gap={1}>
      <Box borderStyle="single" borderColor={theme.accent} paddingX={2} paddingY={1} flexDirection="column" gap={1}>
        <Text bold color={theme.accent}>Workspace Access</Text>
        <Text color={theme.fg}>{cwd}</Text>
        <Text color={theme.fgDim}>
          Nexus will be able to read, edit, and run files in this directory.
        </Text>
      </Box>

      <Box flexDirection="column" paddingX={1}>
        {CHOICES.map((c, i) => (
          <Box key={c.id} gap={1}>
            <Text color={i === cursor ? theme.accent : theme.fgDim}>
              {i === cursor ? glyphs.prompt : " "}
            </Text>
            <Text bold={i === cursor} color={c.id === "exit" ? (i === cursor ? theme.danger : theme.fgDim) : (i === cursor ? theme.fg : theme.fgMuted)}>
              {c.label}
            </Text>
          </Box>
        ))}
      </Box>

      <Text color={theme.fgDim}>↑↓ navigate · Enter confirm · Esc exit</Text>
    </Box>
  );
}
