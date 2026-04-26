import { Box, Text, useStdout } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";
import { HRule } from "./primitives.js";

const BANNER = [
  "  ███▄    █ ▓█████ ▒██   ██▒ █    ██   ██████ ",
  "  ██ ▀█   █ ▓█   ▀ ▒▒ █ █ ▒░ ██  ▓██▒▒██    ▒ ",
  " ▓██  ▀█ ██▒▒███   ░░  █   ░▓██  ▒██░░ ▓██▄   ",
  " ▓██▒  ▐▌██▒▒▓█  ▄  ░ █ █ ▒ ▓▓█  ░██░  ▒   ██▒",
  " ▒██░   ▓██░░▒████▒▒██▒ ▒██▒▒▒█████▓ ▒██████▒▒",
];

const COMMANDS: Array<{ cmd: string; desc: string }> = [
  { cmd: "/chat",     desc: "chat mode (default)" },
  { cmd: "/agent",    desc: "agent mode (tool use)" },
  { cmd: "/plan",     desc: "plan mode (step-by-step)" },
  { cmd: "/model",    desc: "switch model at runtime" },
  { cmd: "/theme",    desc: "cycle theme" },
  { cmd: "/sessions", desc: "list saved sessions" },
  { cmd: "/clear",    desc: "clear conversation" },
  { cmd: "/help",     desc: "show command list" },
];

type Props = {
  connected?: boolean;
  runtimeLabel?: string;
};

export function IdleScreen({ connected = true, runtimeLabel = "lm-studio" }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const width = stdout.columns ?? 80;
  const twoCol = width >= 88;

  const half = Math.ceil(COMMANDS.length / 2);
  const leftCmds = twoCol ? COMMANDS.slice(0, half) : COMMANDS;
  const rightCmds = twoCol ? COMMANDS.slice(half) : [];

  const cmdColWidth = 12;

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1} gap={1}>
      {/* Logo */}
      <Box flexDirection="column">
        {BANNER.map((line, i) => (
          <Text key={i} color={theme.accent}>{line}</Text>
        ))}
      </Box>

      {/* Status line */}
      <Box gap={2}>
        <Text color={theme.fgMuted}>local AI coding agent</Text>
        <Text color={theme.fgDim}>·</Text>
        <Text color={theme.fgMuted}>
          <Text color={connected ? theme.success : theme.danger}>●</Text>
          {" "}{runtimeLabel}
        </Text>
      </Box>

      <HRule label="QUICK START" />

      {/* Command list — two columns when wide enough */}
      <Box flexDirection="row" gap={4}>
        <Box flexDirection="column" gap={0}>
          {leftCmds.map(({ cmd, desc }) => (
            <Box key={cmd} gap={1}>
              <Box width={cmdColWidth}>
                <Text bold color={theme.accent}>{cmd}</Text>
              </Box>
              <Text color={theme.fgMuted}>{desc}</Text>
            </Box>
          ))}
        </Box>
        {twoCol && rightCmds.length > 0 && (
          <Box flexDirection="column" gap={0}>
            {rightCmds.map(({ cmd, desc }) => (
              <Box key={cmd} gap={1}>
                <Box width={cmdColWidth}>
                  <Text bold color={theme.accent}>{cmd}</Text>
                </Box>
                <Text color={theme.fgMuted}>{desc}</Text>
              </Box>
            ))}
          </Box>
        )}
      </Box>

      <Text color={theme.fgDim}>
        tip — press <Text color={theme.accent}>⇥</Text> to reference a file · <Text color={theme.accent}>@</Text> to mention a symbol
      </Text>
    </Box>
  );
}
