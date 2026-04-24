import { Box, Text } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { AppState, MessageState, ToolCallEntry } from "@nexus-v1/state-store";
import { useBlink, useSpinner } from "./hooks.js";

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

function AssistantTurn({ message }: { message: MessageState }): React.JSX.Element {
  const streaming = !message.completed;
  const cursorVisible = useBlink(streaming);
  const textColor = streaming ? theme.fgMuted : theme.fg;
  return (
    <Box marginBottom={1}>
      <Text color={theme.accentDim}>{glyphs.assistant} </Text>
      <Box flexDirection="column" flexGrow={1}>
        <Text color={textColor}>
          {message.text || (streaming ? "thinking…" : "")}
          {streaming && (
            <Text color={theme.accent}>{cursorVisible ? glyphs.cursor : " "}</Text>
          )}
        </Text>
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

function ToolCard({ entry }: { entry: ToolCallEntry }): React.JSX.Element {
  const pending = entry.status === "pending";
  const spinner = useSpinner(pending);

  const statusColor =
    entry.status === "ok" ? theme.success
    : entry.status === "failed" ? theme.danger
    : theme.accent;

  const statusGlyph = pending ? spinner
    : entry.status === "ok" ? glyphs.ok
    : glyphs.fail;

  return (
    <Box marginBottom={1}>
      <Text color={statusColor}>│ </Text>
      <Box flexDirection="column">
        <Box gap={1}>
          <Text color={statusColor}>{statusGlyph}</Text>
          <Text bold color={theme.fg}>{entry.toolName}</Text>
          <Text color={theme.fgMuted}>{entry.intent.slice(0, 60)}</Text>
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

type Props = {
  state: AppState;
  maxMessages?: number;
};

export function MessagesPane({ state, maxMessages = 8 }: Props): React.JSX.Element {
  const messages = state.messages.slice(-maxMessages);
  const toolCalls = state.toolCalls;

  if (messages.length === 0 && toolCalls.length === 0) {
    return (
      <Box paddingX={1} paddingY={1}>
        <Text color={theme.fgDim}>No messages yet. Send a prompt to begin.</Text>
      </Box>
    );
  }

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1}>
      {messages.map((message) => {
        if (message.role === "user") return <UserTurn key={message.id} message={message} />;
        if (message.role === "assistant") return <AssistantTurn key={message.id} message={message} />;
        return <SystemMessage key={message.id} message={message} />;
      })}
      {toolCalls.length > 0 && (
        <Box flexDirection="column" marginTop={1}>
          {toolCalls.map((tc) => (
            <ToolCard key={tc.callId} entry={tc} />
          ))}
        </Box>
      )}
    </Box>
  );
}
