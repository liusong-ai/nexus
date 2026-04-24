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
      <KeyHint k="j/k" desc="scroll" />
      <KeyHint k="[/]" desc="file" />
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

// Rough local model context window estimate: 8k tokens ≈ 32k chars.
// The system prompt (~1.5k chars) is added as a fixed overhead.
const CTX_WINDOW_CHARS = 32_000;
const CTX_SYSTEM_OVERHEAD = 1_500;
const CTX_BAR_WIDTH = 12;

function barColor(pct: number): string {
  if (pct >= 90) return theme.danger;
  if (pct >= 70) return theme.warn;
  return theme.accent;
}

function CtxBar({ pct }: { pct: number }): React.JSX.Element {
  const filled = Math.round((pct / 100) * CTX_BAR_WIDTH);
  const empty = CTX_BAR_WIDTH - filled;
  const color = barColor(pct);
  return (
    <Box gap={1}>
      <Text color={theme.fgDim}>ctx</Text>
      <Text>
        <Text color={color}>{"█".repeat(filled)}</Text>
        <Text color={theme.borderDim}>{"░".repeat(empty)}</Text>
      </Text>
      <Text color={color}>{pct}%</Text>
    </Box>
  );
}

export function BottomBar({ state, submitting, messageCount }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const width = stdout.columns ?? 80;
  const mode = deriveMode(state, submitting);

  // Sum actual message text lengths for a realistic ctx estimate.
  const messageChars = state.messages.reduce((sum, m) => sum + m.text.length, 0);
  const ctxPct = Math.min(100, Math.round(((messageChars + CTX_SYSTEM_OVERHEAD) / CTX_WINDOW_CHARS) * 100));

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
        <CtxBar pct={ctxPct} />
      </Box>
    </Box>
  );
}
