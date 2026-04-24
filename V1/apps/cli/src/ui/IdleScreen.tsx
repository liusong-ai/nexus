import { Box, Text } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";
import { HRule } from "./primitives.js";

const BANNER = [
  " ███╗   ██╗███████╗██╗  ██╗██╗   ██╗███████╗",
  " ████╗  ██║██╔════╝╚██╗██╔╝██║   ██║██╔════╝",
  " ██╔██╗ ██║█████╗   ╚███╔╝ ██║   ██║███████╗",
  " ██║╚██╗██║██╔══╝   ██╔██╗ ██║   ██║╚════██║",
  " ██║ ╚████║███████╗██╔╝ ██╗╚██████╔╝███████║",
  " ╚═╝  ╚═══╝╚══════╝╚═╝  ╚═╝ ╚═════╝ ╚══════╝",
];

const COMMANDS: Array<{ cmd: string; desc: string }> = [
  { cmd: "/chat",     desc: "switch to chat mode (default)" },
  { cmd: "/agent",    desc: "switch to agent mode (tool use)" },
  { cmd: "/plan",     desc: "switch to plan mode (step-by-step)" },
  { cmd: "/model",    desc: "switch active model at runtime" },
  { cmd: "/theme",    desc: "cycle theme — midnight, nord, ember, smoke" },
  { cmd: "/sessions", desc: "list recent saved sessions" },
  { cmd: "/clear",    desc: "clear conversation history" },
  { cmd: "/help",     desc: "show this command list" },
];

type Props = {
  connected?: boolean;
  runtimeLabel?: string;
};

export function IdleScreen({ connected = true, runtimeLabel = "lm-studio" }: Props): React.JSX.Element {
  return (
    <Box flexDirection="column" paddingX={1} paddingY={1} gap={1}>
      <Box flexDirection="column">
        {BANNER.map((line, i) => (
          <Text key={i} color={theme.accent}>{line}</Text>
        ))}
      </Box>

      <Box gap={2}>
        <Text color={theme.fgMuted}>ready</Text>
        <Text color={theme.fgDim}>·</Text>
        <Text color={theme.fgMuted}>
          connected{" "}
          <Text color={connected ? theme.success : theme.danger}>●</Text>
          {" "}{runtimeLabel}
        </Text>
      </Box>

      <HRule label="quick start" />

      <Box flexDirection="column" gap={0}>
        {COMMANDS.map(({ cmd, desc }) => (
          <Box key={cmd} gap={2}>
            <Box width={10}>
              <Text bold color={theme.accent}>{cmd}</Text>
            </Box>
            <Text color={theme.fgMuted}>{desc}</Text>
          </Box>
        ))}
      </Box>

      <Text color={theme.fgDim}>
        tip — press <Text color={theme.accent}>/</Text> to open commands · <Text color={theme.accent}>⇥</Text> to reference a file
      </Text>
    </Box>
  );
}
