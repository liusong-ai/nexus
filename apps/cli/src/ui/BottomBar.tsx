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
    <Box gap={1} flexShrink={0}>
      <Text color={theme.accent} bold>{k}</Text>
      <Text color={theme.fgMuted}>{desc}</Text>
    </Box>
  );
}

function IdleKeys({ compact }: { compact: boolean }): React.JSX.Element {
  return compact ? (
    <Box gap={2} flexShrink={0}>
      <KeyHint k="/" desc="cmds" />
      <KeyHint k="^C" desc="exit" />
    </Box>
  ) : (
    <Box gap={2} flexShrink={0}>
      <KeyHint k="/" desc="cmds" />
      <KeyHint k="?" desc="help" />
      <KeyHint k="^C" desc="exit" />
    </Box>
  );
}

function StreamingKeys({ compact }: { compact: boolean }): React.JSX.Element {
  return (
    <Box gap={2} flexShrink={0}>
      <KeyHint k="Esc" desc="interrupt" />
      {!compact && <KeyHint k="^C" desc="cancel" />}
    </Box>
  );
}

function ApprovalKeys({ compact }: { compact: boolean }): React.JSX.Element {
  return compact ? (
    <Box gap={1} flexShrink={0}>
      <KeyHint k="Y" desc="once" />
      <KeyHint k="N" desc="deny" />
    </Box>
  ) : (
    <Box gap={2} flexShrink={0}>
      <KeyHint k="Y" desc="once" />
      <KeyHint k="T" desc="task" />
      <KeyHint k="S" desc="session" />
      <KeyHint k="W" desc="workspace" />
      <KeyHint k="N" desc="deny" />
    </Box>
  );
}

function ReviewKeys({ compact }: { compact: boolean }): React.JSX.Element {
  return compact ? (
    <Box gap={1} flexShrink={0}>
      <KeyHint k="a" desc="apply" />
      <KeyHint k="r" desc="reject" />
    </Box>
  ) : (
    <Box gap={2} flexShrink={0}>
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

const CHARS_PER_TOKEN = 4;
const DEFAULT_CTX_TOKENS = 8_192;
const CTX_SYSTEM_OVERHEAD_CHARS = 1_500;
const CTX_BAR_WIDTH = 12;
const CTX_BAR_WIDTH_COMPACT = 6;

function barColor(pct: number): string {
  if (pct >= 90) return theme.danger;
  if (pct >= 70) return theme.warn;
  return theme.accent;
}

function CtxBar({
  pct,
  tokens,
  compact,
}: {
  pct: number;
  tokens: number;
  compact: boolean;
}): React.JSX.Element {
  const width = compact ? CTX_BAR_WIDTH_COMPACT : CTX_BAR_WIDTH;
  const filled = Math.round((pct / 100) * width);
  const empty = width - filled;
  const color = barColor(pct);
  const label = tokens >= 1024 ? `${Math.round(tokens / 1024)}k` : String(tokens);

  if (compact) {
    return (
      <Box gap={1} flexShrink={0}>
        <Text color={theme.fgDim}>ctx</Text>
        <Text color={color}>{pct}%</Text>
      </Box>
    );
  }

  return (
    <Box gap={1} flexShrink={0}>
      <Text color={theme.fgDim}>ctx/{label}</Text>
      <Text>
        <Text color={color}>{"█".repeat(filled)}</Text>
        <Text color={theme.borderDim}>{"░".repeat(empty)}</Text>
      </Text>
      <Text color={color}>{pct}%</Text>
    </Box>
  );
}

function RagBadge({
  status,
  progress,
  compact,
}: {
  status: RagStatus;
  progress?: { done: number; total: number };
  compact: boolean;
}): React.JSX.Element | null {
  if (status === "off") return null;

  let label: string;
  if (status === "ready") {
    label = compact ? "rag" : "rag:vec";
  } else if (status === "embedding") {
    label = progress ? (compact ? "rag:…" : `rag:${progress.done}/${progress.total}`) : "rag:…";
  } else {
    label = compact ? "bm25" : "rag:bm25";
  }

  const color = status === "ready" ? theme.success : status === "embedding" ? theme.warn : theme.fgDim;
  return <Text color={color} wrap="truncate">{label}</Text>;
}

export function BottomBar({
  state,
  submitting,
  messageCount,
  contextLengthTokens,
  ragStatus,
  ragProgress,
}: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const width = stdout.columns ?? 80;
  const compact = width < 90;
  const veryCompact = width < 70;

  const mode = deriveMode(state, submitting);

  const ctxTokens = contextLengthTokens ?? DEFAULT_CTX_TOKENS;
  const ctxWindowChars = ctxTokens * CHARS_PER_TOKEN;
  const messageChars = state.messages.reduce((sum, m) => sum + m.text.length, 0);
  const ctxPct = Math.min(
    100,
    Math.round(((messageChars + CTX_SYSTEM_OVERHEAD_CHARS) / ctxWindowChars) * 100),
  );

  return (
    <Box height={2} flexShrink={0} flexDirection="column" overflow="hidden">
      <Box height={1} flexShrink={0} overflow="hidden">
        <Text color={theme.border} wrap="truncate">
          {"─".repeat(Math.max(0, width))}
        </Text>
      </Box>

      <Box
        height={1}
        flexShrink={0}
        paddingX={1}
        justifyContent="space-between"
        overflow="hidden"
      >
        <Box flexShrink={1} overflow="hidden">
          {mode === "idle" && <IdleKeys compact={compact} />}
          {mode === "streaming" && <StreamingKeys compact={compact} />}
          {mode === "approval" && <ApprovalKeys compact={compact} />}
          {mode === "review" && <ReviewKeys compact={compact} />}
        </Box>

        {!veryCompact && (
          <Box gap={2} flexShrink={0} overflow="hidden">
            {ragStatus !== undefined && ragStatus !== "off" && (
              <RagBadge
                status={ragStatus}
                compact={compact}
                {...(ragProgress !== undefined ? { progress: ragProgress } : {})}
              />
            )}
            <CtxBar pct={ctxPct} tokens={ctxTokens} compact={compact} />
          </Box>
        )}
      </Box>
    </Box>
  );
}