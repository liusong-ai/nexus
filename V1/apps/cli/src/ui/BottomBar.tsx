import { Box, Text, useStdout } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";
import type { AppState } from "@nexus-v1/state-store";

type Mode = "idle" | "streaming" | "approval" | "review";

function deriveMode(state: AppState, submitting: boolean): Mode {
  if (state.approval.pending) return "approval";
  if (state.review.active) return "review";
  if (submitting) return "streaming";
  return "idle";
}

function KeyHint({ k, desc }: { k: string; desc: string }): React.JSX.Element {
  return (
    <Text>
      <Text color={theme.accent}>[{k}]</Text>
      <Text color={theme.fgMuted}> {desc}</Text>
    </Text>
  );
}

function IdleKeys(): React.JSX.Element {
  return (
    <Box gap={2}>
      <KeyHint k="/" desc="cmds" />
      <KeyHint k="?" desc="help" />
      <KeyHint k="^C" desc="exit" />
    </Box>
  );
}

function StreamingKeys(): React.JSX.Element {
  return (
    <Box gap={2}>
      <KeyHint k="Esc" desc="interrupt" />
      <KeyHint k="^C" desc="cancel" />
    </Box>
  );
}

function ApprovalKeys(): React.JSX.Element {
  return (
    <Box gap={2}>
      <KeyHint k="Y" desc="once" />
      <KeyHint k="T" desc="task" />
      <KeyHint k="S" desc="session" />
      <KeyHint k="W" desc="workspace" />
      <KeyHint k="N" desc="deny" />
    </Box>
  );
}

function ReviewKeys(): React.JSX.Element {
  return (
    <Box gap={2}>
      <KeyHint k="j/k" desc="select" />
      <KeyHint k="a/r" desc="selected" />
      <KeyHint k="A/R" desc="all" />
    </Box>
  );
}

type Props = {
  state: AppState;
  submitting: boolean;
  messageCount: number;
};

export function BottomBar({ state, submitting, messageCount }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const width = stdout.columns ?? 80;
  const mode = deriveMode(state, submitting);

  const ctxPct = Math.min(100, Math.round((messageCount / 20) * 100));
  const ctxBar = `ctx ${ctxPct}%`;

  return (
    <Box flexDirection="column">
      <Text color={theme.border}>{"─".repeat(width)}</Text>
      <Box paddingX={1} justifyContent="space-between">
        <Box>
          {mode === "idle" && <IdleKeys />}
          {mode === "streaming" && <StreamingKeys />}
          {mode === "approval" && <ApprovalKeys />}
          {mode === "review" && <ReviewKeys />}
        </Box>
        <Text color={theme.fgDim}>{ctxBar}</Text>
      </Box>
    </Box>
  );
}
