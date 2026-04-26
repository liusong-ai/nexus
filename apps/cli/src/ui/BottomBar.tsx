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
    <Box gap={1}>
      <Text color={theme.accent} bold>{k}</Text>
      <Text color={theme.fgMuted}>{desc}</Text>
    </Box>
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
      <KeyHint k="a" desc="apply" />
      <KeyHint k="r" desc="reject" />
      <KeyHint k="A" desc="apply all" />
      <KeyHint k="R" desc="revert all" />
      <KeyHint k="j/k" desc="scroll" />
      <KeyHint k="[/]" desc="file" />
    </Box>
  );
}

export type RagStatus = "off" | "bm25" | "embedding" | "ready";

type Props = {
  state: AppState;
  submitting: boolean;
  messageCount: number;
  contextLengthTokens?: number;
  ragStatus?: RagStatus;
  ragProgress?: { done: number; total: number } | undefined;
};

// ~4 chars per token average for mixed Chinese/English/code content.
const CHARS_PER_TOKEN = 4;
const DEFAULT_CTX_TOKENS = 8_192;
const CTX_SYSTEM_OVERHEAD_CHARS = 1_500;
const CTX_BAR_WIDTH = 12;

function barColor(pct: number): string {
  if (pct >= 90) return theme.danger;
  if (pct >= 70) return theme.warn;
  return theme.accent;
}

function CtxBar({ pct, tokens }: { pct: number; tokens: number }): React.JSX.Element {
  const filled = Math.round((pct / 100) * CTX_BAR_WIDTH);
  const empty = CTX_BAR_WIDTH - filled;
  const color = barColor(pct);
  const label = tokens >= 1024 ? `${Math.round(tokens / 1024)}k` : String(tokens);
  return (
    <Box gap={1}>
      <Text color={theme.fgDim}>ctx/{label}</Text>
      <Text>
        <Text color={color}>{"█".repeat(filled)}</Text>
        <Text color={theme.borderDim}>{"░".repeat(empty)}</Text>
      </Text>
      <Text color={color}>{pct}%</Text>
    </Box>
  );
}

function RagBadge({ status, progress }: { status: RagStatus; progress?: { done: number; total: number } }): React.JSX.Element | null {
  if (status === "off") return null;
  let label: string;
  if (status === "ready") {
    label = "rag:vec";
  } else if (status === "embedding") {
    label = progress ? `rag:${progress.done}/${progress.total}` : "rag:…";
  } else {
    label = "rag:bm25";
  }
  const color = status === "ready" ? theme.success : status === "embedding" ? theme.warn : theme.fgDim;
  return <Text color={color}>{label}</Text>;
}

export function BottomBar({ state, submitting, messageCount, contextLengthTokens, ragStatus, ragProgress }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const width = stdout.columns ?? 80;
  const mode = deriveMode(state, submitting);

  const ctxTokens = contextLengthTokens ?? DEFAULT_CTX_TOKENS;
  const ctxWindowChars = ctxTokens * CHARS_PER_TOKEN;
  const messageChars = state.messages.reduce((sum, m) => sum + m.text.length, 0);
  const ctxPct = Math.min(100, Math.round(((messageChars + CTX_SYSTEM_OVERHEAD_CHARS) / ctxWindowChars) * 100));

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
        <Box gap={2}>
          {ragStatus !== undefined && ragStatus !== "off" && <RagBadge status={ragStatus} {...(ragProgress !== undefined ? { progress: ragProgress } : {})} />}
          <CtxBar pct={ctxPct} tokens={ctxTokens} />
        </Box>
      </Box>
    </Box>
  );
}
