import { Box, Text, useStdout } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { AppState, MessageState, ToolCallEntry } from "@nexus-v1/state-store";
import { useBlink, useElapsed, useSpinner } from "./hooks.js";

const COLLAPSE_LINES = 10;
const STREAM_TAIL_LINES = 8;   // max lines shown while streaming
const FULL_SHOW_RECENT = 2;
const TOOL_PANE_WIDTH = 42;

// For completed text: clip from the front so the line fits the column.
// For streaming text: show the TAIL so the latest characters are always visible.
function truncLine(line: string, maxCols: number, streaming = false): string {
  if (line.length <= maxCols) return line;
  if (streaming) return "…" + line.slice(-(maxCols - 1));
  return line.slice(0, maxCols - 1) + "…";
}

function prepareLines(text: string, maxCols: number, streaming = false): string[] {
  return text.split("\n").map((l) => truncLine(l, maxCols, streaming));
}

type UserProps = { message: MessageState; maxCols: number };
function UserTurn({ message, maxCols }: UserProps): React.JSX.Element {
  const lines = prepareLines(message.text, maxCols - 2);
  return (
    <Box marginBottom={1}>
      <Text color={theme.accent}>│ </Text>
      <Box flexDirection="column" flexGrow={1}>
        <Text bold color={theme.accent}>{glyphs.userPrefix}</Text>
        <Text color={theme.fg}>{lines.join("\n")}</Text>
      </Box>
    </Box>
  );
}

type AssistantProps = { message: MessageState; collapse?: boolean; maxCols: number };
function AssistantTurn({ message, collapse = false, maxCols }: AssistantProps): React.JSX.Element {
  const streaming = !message.completed;
  const cursorVisible = useBlink(streaming);
  const elapsedMs = useElapsed(streaming);

  const allLines = prepareLines(message.text, maxCols - 2, streaming);
  const tokenEst = Math.round(message.text.length / 4);
  const elapsedSec = (elapsedMs / 1000).toFixed(1);

  let displayLines: string[];
  let hiddenAbove = 0;
  let hiddenBelow = 0;

  if (streaming) {
    if (allLines.length > STREAM_TAIL_LINES) {
      hiddenAbove = allLines.length - STREAM_TAIL_LINES;
      displayLines = allLines.slice(-STREAM_TAIL_LINES);
    } else {
      displayLines = allLines;
    }
  } else if (collapse && allLines.length > COLLAPSE_LINES) {
    displayLines = allLines.slice(0, COLLAPSE_LINES);
    hiddenBelow = allLines.length - COLLAPSE_LINES;
  } else {
    displayLines = allLines;
  }

  const displayText = displayLines.join("\n");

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
        {hiddenAbove > 0 && (
          <Text color={theme.borderDim}>↑ {hiddenAbove} lines…</Text>
        )}
        <Text color={streaming ? theme.fgMuted : theme.fg}>
          {displayText}
          {streaming && (
            <Text color={theme.accent}>{cursorVisible ? glyphs.cursor : " "}</Text>
          )}
        </Text>
        {hiddenBelow > 0 && (
          <Text color={theme.borderDim}>··· {hiddenBelow} more lines ···</Text>
        )}
      </Box>
    </Box>
  );
}

type SystemProps = { message: MessageState; maxCols: number };
function SystemMessage({ message, maxCols }: SystemProps): React.JSX.Element {
  const lines = prepareLines(message.text, maxCols - 2);
  return (
    <Box marginBottom={1} paddingLeft={2}>
      <Text color={theme.fgDim} italic>{lines.join("\n")}</Text>
    </Box>
  );
}

function formatDuration(startedAt: string, completedAt?: string): string | null {
  if (!completedAt) return null;
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

// maxIntent/maxSummary shrink for the narrow right panel.
type ToolCardProps = { entry: ToolCallEntry; maxIntent?: number; maxSummary?: number };
function ToolCard({ entry, maxIntent = 55, maxSummary = 110 }: ToolCardProps): React.JSX.Element {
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
    <Box marginBottom={0}>
      <Text color={statusColor}>│ </Text>
      <Box flexDirection="column">
        <Box gap={1}>
          <Text color={statusColor}>{statusGlyph}</Text>
          <Text bold color={theme.fg}>{entry.toolName}</Text>
          {!pending && duration && <Text color={theme.fgDim}>{duration}</Text>}
          {pending && <Text color={theme.fgDim}>{(elapsedMs / 1000).toFixed(1)}s</Text>}
        </Box>
        <Box paddingLeft={2}>
          <Text color={theme.fgMuted}>{entry.intent.slice(0, maxIntent)}</Text>
        </Box>
        {entry.summary && (
          <Box paddingLeft={2}>
            <Text color={theme.fgDim}>{entry.summary.slice(0, maxSummary)}</Text>
          </Box>
        )}
      </Box>
    </Box>
  );
}

type Props = {
  state: AppState;
  maxMessages?: number;
  reservedRight?: number;
};

export function MessagesPane({ state, maxMessages = 8, reservedRight = 0 }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const termWidth = (stdout.columns ?? 80) - reservedRight;
  const toolCalls = state.toolCalls;
  const hasTools = toolCalls.length > 0;

  // Reserve space for border (2) + padding (2) in the tool pane.
  const leftWidth = hasTools ? termWidth - TOOL_PANE_WIDTH - 4 : termWidth - 2;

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
    <Box flexDirection="column" paddingX={1} paddingY={1} width={leftWidth} flexShrink={0}>
      {messages.map((message, idx) => {
        const isRecent = idx >= totalVisible - FULL_SHOW_RECENT;
        if (message.role === "user") return <UserTurn key={message.id} message={message} maxCols={leftWidth} />;
        if (message.role === "assistant") return <AssistantTurn key={message.id} message={message} collapse={!isRecent} maxCols={leftWidth} />;
        return <SystemMessage key={message.id} message={message} maxCols={leftWidth} />;
      })}
    </Box>
  );

  if (!hasTools) return messageList;

  // Tool pane: narrow intent/summary to fit 42-col panel.
  const toolMaxIntent = TOOL_PANE_WIDTH - 6;
  const toolMaxSummary = TOOL_PANE_WIDTH - 4;

  return (
    <Box flexDirection="row">
      {messageList}
      <Box
        flexDirection="column"
        width={TOOL_PANE_WIDTH}
        flexShrink={0}
        borderStyle="single"
        borderColor={theme.borderDim}
        paddingX={1}
        paddingY={0}
      >
        <Text color={theme.fgDim} bold>tools</Text>
        {toolCalls.map((tc) => (
          <ToolCard key={tc.callId} entry={tc} maxIntent={toolMaxIntent} maxSummary={toolMaxSummary} />
        ))}
      </Box>
    </Box>
  );
}
