import { Box, Text, useStdout } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { AppState, MessageState, ToolCallEntry } from "@nexus-v1/state-store";
import { useBlink, useElapsed, useSpinner } from "./hooks.js";

const COLLAPSE_LINES = 10;
const FULL_SHOW_RECENT = 2;

function UserTurn({ message }: { message: MessageState }): React.JSX.Element {
  return (
    <Box marginBottom={1}>
      <Text color={theme.accent}>│ </Text>
      <Box flexDirection="column" flexGrow={1}>
        <Text bold color={theme.accent}>{glyphs.userPrefix}</Text>
        <Text color={theme.fg}>{message.text}</Text>
      </Box>
    </Box>
  );
}

function AssistantTurn({ message, collapse = false }: { message: MessageState; collapse?: boolean }): React.JSX.Element {
  const streaming = !message.completed;
  const cursorVisible = useBlink(streaming);
  const elapsedMs = useElapsed(streaming);

  const lines = message.text.split("\n");
  const shouldCollapse = collapse && !streaming && lines.length > COLLAPSE_LINES;
  const displayText = shouldCollapse ? lines.slice(0, COLLAPSE_LINES).join("\n") : message.text;
  const hiddenLines = shouldCollapse ? lines.length - COLLAPSE_LINES : 0;

  // Rough token estimate: ~4 chars per token (local model average)
  const tokenEst = Math.round(message.text.length / 4);
  const elapsedSec = (elapsedMs / 1000).toFixed(1);

  return (
    <Box marginBottom={1}>
      <Text color={theme.accentDim}>{glyphs.assistant} </Text>
      <Box flexDirection="column" flexGrow={1}>
        {streaming && (
          <Box gap={1} marginBottom={0}>
            <Text color={theme.fgDim}>THINKING</Text>
            <Text color={theme.borderDim}>—</Text>
            {tokenEst > 0 && <Text color={theme.accent}>~{tokenEst} tokens</Text>}
            {tokenEst > 0 && <Text color={theme.borderDim}>·</Text>}
            <Text color={theme.fgMuted}>{elapsedSec}s</Text>
          </Box>
        )}
        <Text color={streaming ? theme.fgMuted : theme.fg}>
          {displayText}
          {streaming && (
            <Text color={theme.accent}>{cursorVisible ? glyphs.cursor : " "}</Text>
          )}
        </Text>
        {shouldCollapse && (
          <Text color={theme.borderDim}>··· {hiddenLines} more lines ···</Text>
        )}
      </Box>
    </Box>
  );
}

function SystemMessage({ message }: { message: MessageState }): React.JSX.Element {
  return (
    <Box marginBottom={1} paddingLeft={2}>
      <Text color={theme.fgDim} italic>{message.text}</Text>
    </Box>
  );
}

function formatDuration(startedAt: string, completedAt?: string): string | null {
  if (!completedAt) return null;
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function ToolCard({ entry }: { entry: ToolCallEntry }): React.JSX.Element {
  const pending = entry.status === "pending";
  const spinner = useSpinner(pending);
  const elapsedMs = useElapsed(pending);

  const statusColor =
    entry.status === "ok" ? theme.success
    : entry.status === "failed" ? theme.danger
    : theme.accent;

  const statusGlyph = pending ? spinner
    : entry.status === "ok" ? glyphs.ok
    : glyphs.fail;

  const duration = !pending ? formatDuration(entry.startedAt, entry.completedAt) : null;

  return (
    <Box marginBottom={1}>
      <Text color={statusColor}>│ </Text>
      <Box flexDirection="column">
        <Box gap={1}>
          <Text color={statusColor}>{statusGlyph}</Text>
          <Text bold color={theme.fg}>{entry.toolName}</Text>
          <Text color={theme.fgMuted}>{entry.intent.slice(0, 60)}</Text>
          {pending && (
            <Text color={theme.fgDim}>{(elapsedMs / 1000).toFixed(1)}s</Text>
          )}
          {duration && (
            <Text color={theme.fgDim}>{duration}</Text>
          )}
        </Box>
        {entry.summary && (
          <Box paddingLeft={2}>
            <Text color={theme.fgMuted}>{entry.summary.slice(0, 120)}</Text>
          </Box>
        )}
      </Box>
    </Box>
  );
}

const TOOL_PANE_WIDTH = 42;

type Props = {
  state: AppState;
  maxMessages?: number;
};

export function MessagesPane({ state, maxMessages = 8 }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const termWidth = stdout.columns ?? 80;
  const toolCalls = state.toolCalls;
  const hasTools = toolCalls.length > 0;
  const leftWidth = hasTools ? termWidth - TOOL_PANE_WIDTH - 2 : termWidth;

  const messages = state.messages.slice(-maxMessages);
  const totalVisible = messages.length;

  if (messages.length === 0 && !hasTools) {
    return (
      <Box paddingX={1} paddingY={1}>
        <Text color={theme.fgDim}>No messages yet. Send a prompt to begin.</Text>
      </Box>
    );
  }

  const messageList = (
    <Box flexDirection="column" paddingX={1} paddingY={1} width={leftWidth}>
      {messages.map((message, idx) => {
        const isRecent = idx >= totalVisible - FULL_SHOW_RECENT;
        if (message.role === "user") return <UserTurn key={message.id} message={message} />;
        if (message.role === "assistant") return <AssistantTurn key={message.id} message={message} collapse={!isRecent} />;
        return <SystemMessage key={message.id} message={message} />;
      })}
    </Box>
  );

  if (!hasTools) return messageList;

  return (
    <Box flexDirection="row">
      {messageList}
      <Box
        flexDirection="column"
        width={TOOL_PANE_WIDTH}
        borderStyle="single"
        borderColor={theme.borderDim}
        paddingX={1}
        paddingY={0}
      >
        <Text color={theme.fgDim} bold>tools</Text>
        {toolCalls.map((tc) => (
          <ToolCard key={tc.callId} entry={tc} />
        ))}
      </Box>
    </Box>
  );
}
