import { Box, Text, useInput } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";

export type ModelOption = {
  runtimeId: string;
  runtimeKind: string;
  modelId: string;
};

type Props = {
  options: ModelOption[];
  currentModelId?: string | undefined;
  cursor: number;
  onCursorChange(idx: number): void;
  onSelect(option: ModelOption): void;
  onCancel(): void;
};

export function ModelPicker({ options, currentModelId, cursor, onCursorChange, onSelect, onCancel }: Props): React.JSX.Element {
  useInput((_ch, key) => {
    if (key.escape) { onCancel(); return; }
    if (key.upArrow) { onCursorChange(Math.max(0, cursor - 1)); return; }
    if (key.downArrow) { onCursorChange(Math.min(options.length - 1, cursor + 1)); return; }
    if (key.return) {
      const opt = options[cursor];
      if (opt) onSelect(opt);
    }
  });

  if (options.length === 0) {
    return (
      <Box flexDirection="column" paddingX={1} paddingY={1} borderStyle="single" borderColor={theme.border}>
        <Text color={theme.fgDim}>No models configured. Edit ~/.config/nexus-v1/runtime.json to add runtimes.</Text>
        <Box marginTop={1}>
          <Text color={theme.fgDim}>Esc to cancel</Text>
        </Box>
      </Box>
    );
  }

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1} borderStyle="single" borderColor={theme.border}>
      <Box marginBottom={1} gap={2}>
        <Text bold color={theme.accent}>Switch model</Text>
        <Text color={theme.fgDim}>↑↓ navigate · Enter select · Esc cancel</Text>
      </Box>
      <Box flexDirection="column">
        {options.map((opt, i) => {
          const sel = i === cursor;
          const isCurrent = opt.modelId === currentModelId;
          return (
            <Box key={`${opt.runtimeId}-${opt.modelId}`} gap={1}>
              <Text color={sel ? theme.accent : theme.fgDim}>{sel ? glyphs.prompt : " "}</Text>
              <Text bold={sel} color={sel ? theme.fg : theme.fgMuted}>{opt.modelId}</Text>
              <Text color={theme.fgDim}>{opt.runtimeKind}</Text>
              {isCurrent && <Text color={theme.success}> (active)</Text>}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
