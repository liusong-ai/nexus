import { Box, Text, useStdout } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { AppState, MessageState } from "@nexus-v1/state-store";
import type { TaskLifecycleState } from "@nexus-v1/task-state";
import { useBlink, useElapsed } from "./hooks.js";

const COLLAPSE_LINES = 8;
const STREAM_TAIL_LINES = 7;
const FULL_SHOW_RECENT = 2;

function truncLine(line: string, maxCols: number, streaming = false): string {
  const safeMax = Math.max(8, maxCols);
  if (line.length <= safeMax) return line;
  if (streaming) return "…" + line.slice(-(safeMax - 1));
  return line.slice(0, safeMax - 1) + "…";
}

function filterToolProtocol(text: string): string {
  return text
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("/tool ")) return false;
      if (trimmed.startsWith("tool.call")) return false;
      if (trimmed.startsWith("tool.result")) return false;
      return true;
    })
    .join("\n")
    .trim();
}

function prepareLines(text: string, maxCols: number, streaming = false): string[] {
  const visibleText = filterToolProtocol(text);
  if (!visibleText) return [];
  return visibleText.split("\n").map((l) => truncLine(l, maxCols, streaming));
}

type UserProps = {
  message: MessageState;
  maxCols: number;
};

function UserTurn({ message, maxCols }: UserProps): React.JSX.Element {
  const lines = prepareLines(message.text, maxCols - 6);

  return (
    <Box width="100%" marginBottom={1} overflow="hidden">
      <Text color={theme.accent}>│ </Text>

      <Box flexDirection="column" flexGrow={1} overflow="hidden">
        <Text bold color={theme.accent}>{glyphs.userPrefix}</Text>

        <Text color={theme.fg} wrap="truncate">
          {lines.join("\n")}
        </Text>
      </Box>
    </Box>
  );
}

function streamingLabel(lifecycle: TaskLifecycleState | null | undefined, hasText: boolean): string | null {
  if (!hasText) {
    // No output yet — show what the model is actually doing
    switch (lifecycle) {
      case "classifying": return "ANALYZING";
      case "planning":    return "PLANNING";
      case "editing":     return "EDITING";
      case "acting":      return "RUNNING";
      default:            return "THINKING";
    }
  }
  // Text is already flowing — status bar not needed, cursor at end of text is enough
  return null;
}

type AssistantProps = {
  message: MessageState;
  collapse?: boolean;
  maxCols: number;
  lifecycle?: TaskLifecycleState | null;
};

function AssistantTurn({
  message,
  collapse = false,
  maxCols,
  lifecycle,
}: AssistantProps): React.JSX.Element {
  const streaming = !message.completed;
  const cursorVisible = useBlink(streaming);
  const elapsedMs = useElapsed(streaming);

  const allLines = prepareLines(message.text, maxCols - 6, streaming);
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

  const hasText = displayLines.length > 0;
  const label = streaming ? streamingLabel(lifecycle, hasText) : null;

  return (
    <Box width="100%" marginBottom={1} overflow="hidden">
      <Text color={theme.accentDim}>{glyphs.assistant} </Text>

      <Box flexDirection="column" flexGrow={1} overflow="hidden">
        {hiddenAbove > 0 && (
          <Text color={theme.borderDim}>↑ {hiddenAbove} lines…</Text>
        )}

        {hasText ? (
          <Text color={streaming ? theme.fgMuted : theme.fg} wrap="truncate">
            {displayLines.join("\n")}
            {streaming && (
              <Text color={theme.accent}>{cursorVisible ? glyphs.cursor : " "}</Text>
            )}
          </Text>
        ) : streaming ? (
          <Text color={theme.fgDim}>
            {cursorVisible ? `${label}…` : `${label} `}
          </Text>
        ) : null}

        {hiddenBelow > 0 && (
          <Text color={theme.borderDim}>··· {hiddenBelow} more lines ···</Text>
        )}

        {/* Status bar: only shown when no text yet, so the label is not redundant */}
        {streaming && !hasText && label && (
          <Box gap={1}>
            <Text color={theme.fgDim}>◌ {label}</Text>
            <Text color={theme.borderDim}>—</Text>
            <Text color={theme.fgMuted}>{elapsedSec}s</Text>
          </Box>
        )}
      </Box>
    </Box>
  );
}

type SystemProps = {
  message: MessageState;
  maxCols: number;
};

function SystemMessage({ message, maxCols }: SystemProps): React.JSX.Element {
  const lines = prepareLines(message.text, maxCols - 6);

  if (lines.length === 0) return <></>;

  return (
    <Box width="100%" marginBottom={1} paddingLeft={2} overflow="hidden">
      <Text color={theme.fgDim} italic wrap="truncate">
        {lines.join("\n")}
      </Text>
    </Box>
  );
}

type Props = {
  state: AppState;
  maxMessages?: number;
};

export function MessagesPane({ state, maxMessages = 5 }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const maxCols = Math.max(40, (stdout.columns ?? 80) - 4);

  const messages = state.messages.slice(-maxMessages);
  const totalVisible = messages.length;

  if (messages.length === 0) {
    return (
      <Box
        width="100%"
        height="100%"
        flexGrow={1}
        paddingX={1}
        paddingY={1}
        overflow="hidden"
      >
        <Text color={theme.fgDim}>No messages yet. Send a prompt to begin.</Text>
      </Box>
    );
  }

  return (
    <Box
      width="100%"
      height="100%"
      flexGrow={1}
      flexDirection="column"
      paddingX={1}
      paddingY={1}
      overflow="hidden"
    >
      {messages.map((message, idx) => {
        const isRecent = idx >= totalVisible - FULL_SHOW_RECENT;

        if (message.role === "user") {
          return (
            <UserTurn
              key={message.id}
              message={message}
              maxCols={maxCols}
            />
          );
        }

        if (message.role === "assistant") {
          const isLastStreaming = idx === messages.length - 1 && !message.completed;
          return (
            <AssistantTurn
              key={message.id}
              message={message}
              collapse={!isRecent}
              maxCols={maxCols}
              {...(isLastStreaming ? { lifecycle: state.task.lifecycle } : {})}
            />
          );
        }

        return (
          <SystemMessage
            key={message.id}
            message={message}
            maxCols={maxCols}
          />
        );
      })}
    </Box>
  );
}