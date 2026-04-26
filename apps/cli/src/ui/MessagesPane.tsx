import { Box, Text, useStdout } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { AppState, MessageState, ToolCallEntry } from "@nexus-v1/state-store";
import { useBlink, useElapsed, useSpinner } from "./hooks.js";

const COLLAPSE_LINES = 10;
const STREAM_TAIL_LINES = 8;
const FULL_SHOW_RECENT = 2;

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

function formatDuration(startedAt: string, completedAt?: string): string | null {
  if (!completedAt) return null;
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function toolIcon(toolName: string): string {
  const n = toolName.toLowerCase();
  if (n.includes("read") || n.includes("file")) return glyphs.read;
  if (n.includes("grep") || n.includes("search") || n.includes("shell") || n.includes("bash") || n.includes("exec")) return glyphs.search;
  if (n.includes("git") || n.includes("branch")) return glyphs.branch;
  return glyphs.section;
}

type ToolCardProps = { entry: ToolCallEntry; maxCols: number };
function ToolCard({ entry, maxCols }: ToolCardProps): React.JSX.Element {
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
  const icon = toolIcon(entry.toolName);
  const maxArgs = Math.max(12, maxCols - entry.toolName.length - 20);
  const maxSummary = Math.max(20, maxCols - 6);

  return (
    <Box marginBottom={1}>
      {/* Left border in status color — matches design's borderLeft style */}
      <Text color={statusColor}>│ </Text>
      <Box flexDirection="column" flexGrow={1}>
        <Box gap={1}>
          <Text color={statusColor}>{statusGlyph}</Text>
          <Text color={theme.fgMuted}>{icon}</Text>
          <Text bold color={theme.fg}>{entry.toolName}</Text>
          {entry.intent && (
            <Text color={theme.fgMuted}>({entry.intent.slice(0, maxArgs)})</Text>
          )}
          {(duration ?? pending) && (
            <Text color={theme.fgDim}>
              {pending ? `${(elapsedMs / 1000).toFixed(1)}s` : (duration ?? "")}
            </Text>
          )}
        </Box>
        {entry.summary && (
          <Box paddingLeft={3}>
            <Text color={theme.fgMuted}>{entry.summary.slice(0, maxSummary)}</Text>
          </Box>
        )}
      </Box>
    </Box>
  );
}

function ToolSummary({ toolCalls }: { toolCalls: readonly ToolCallEntry[] }): React.JSX.Element {
  const ok = toolCalls.filter((t) => t.status === "ok").length;
  const running = toolCalls.filter((t) => t.status === "pending").length;
  const failed = toolCalls.filter((t) => t.status === "failed").length;
  return (
    <Box gap={3} paddingLeft={2} marginBottom={1}>
      <Text color={theme.fgMuted}>calls <Text color={theme.fg}>{toolCalls.length}</Text></Text>
      {ok > 0 && <Text color={theme.fgMuted}>ok <Text color={theme.success}>{ok}</Text></Text>}
      {running > 0 && <Text color={theme.fgMuted}>running <Text color={theme.accent}>{running}</Text></Text>}
      {failed > 0 && <Text color={theme.fgMuted}>failed <Text color={theme.danger}>{failed}</Text></Text>}
    </Box>
  );
}

type AssistantProps = {
  message: MessageState;
  collapse?: boolean;
  maxCols: number;
  toolCalls?: readonly ToolCallEntry[];
};
function AssistantTurn({ message, collapse = false, maxCols, toolCalls = [] as readonly ToolCallEntry[] }: AssistantProps): React.JSX.Element {
  const streaming = !message.completed;
  const cursorVisible = useBlink(streaming);
  const elapsedMs = useElapsed(streaming);

  const allLines = prepareLines(message.text, maxCols - 2, streaming);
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

  return (
    <Box marginBottom={1}>
      <Text color={theme.accentDim}>{glyphs.assistant} </Text>
      <Box flexDirection="column" flexGrow={1}>
        {hiddenAbove > 0 && (
          <Text color={theme.borderDim}>↑ {hiddenAbove} lines…</Text>
        )}
        <Text color={streaming ? theme.fgMuted : theme.fg}>
          {displayLines.join("\n")}
          {streaming && (
            <Text color={theme.accent}>{cursorVisible ? glyphs.cursor : " "}</Text>
          )}
        </Text>
        {hiddenBelow > 0 && (
          <Text color={theme.borderDim}>··· {hiddenBelow} more lines ···</Text>
        )}

        {/* Tool calls rendered inline, above the THINKING indicator */}
        {toolCalls.length > 0 && (
          <Box flexDirection="column" marginTop={0}>
            {toolCalls.map((tc) => (
              <ToolCard key={tc.callId} entry={tc} maxCols={maxCols} />
            ))}
            <ToolSummary toolCalls={toolCalls} />
          </Box>
        )}

        {/* THINKING indicator at the bottom of the streaming turn */}
        {streaming && (
          <Box gap={1}>
            <Text color={theme.fgDim}>◌ THINKING</Text>
            <Text color={theme.borderDim}>—</Text>
            <Text color={theme.fgMuted}>{elapsedSec}s</Text>
          </Box>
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

type Props = {
  state: AppState;
  maxMessages?: number;
};

export function MessagesPane({ state, maxMessages = 8 }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const maxCols = (stdout.columns ?? 80) - 2;
  const toolCalls = state.toolCalls;

  const messages = state.messages.slice(-maxMessages);

  if (messages.length === 0 && toolCalls.length === 0) {
    return (
      <Box paddingX={1} paddingY={1}>
        <Text color={theme.fgDim}>No messages yet. Send a prompt to begin.</Text>
      </Box>
    );
  }

  const totalVisible = messages.length;

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1}>
      {messages.map((message, idx) => {
        const isRecent = idx >= totalVisible - FULL_SHOW_RECENT;
        const isLastMessage = idx === messages.length - 1;
        const isStreaming = !message.completed;

        if (message.role === "user") {
          return <UserTurn key={message.id} message={message} maxCols={maxCols} />;
        }
        if (message.role === "assistant") {
          return (
            <AssistantTurn
              key={message.id}
              message={message}
              collapse={!isRecent}
              maxCols={maxCols}
              toolCalls={isLastMessage && isStreaming ? toolCalls : []}
            />
          );
        }
        return <SystemMessage key={message.id} message={message} maxCols={maxCols} />;
      })}
    </Box>
  );
}
