import { Box, Text } from "ink";
import React from "react";
import { glyphs, theme } from "@nexus-v1/design-system";
import type { AppState, SubtaskState } from "@nexus-v1/state-store";
import { useSpinner } from "./hooks.js";

const PANEL_WIDTH = 28;
const INNER_WIDTH = PANEL_WIDTH - 2; // minus separator + space

const ACTIVE_STATES = new Set(["classifying", "acting", "editing", "planning"]);

function lifecycleColor(lc: string | undefined): string {
  if (lc === "completed") return theme.success;
  if (lc === "failed") return theme.danger;
  if (lc === "waiting_approval") return theme.warn;
  if (lc && ACTIVE_STATES.has(lc)) return theme.accent;
  return theme.fgDim;
}

function SubtaskRow({ st }: { st: SubtaskState }): React.JSX.Element {
  const running = st.status === "running";
  const spinner = useSpinner(running);
  const color =
    st.status === "completed" ? theme.success
    : st.status === "failed" ? theme.danger
    : running ? theme.accent
    : theme.fgDim;
  const glyph = running ? spinner
    : st.status === "completed" ? glyphs.ok
    : st.status === "failed" ? glyphs.fail
    : glyphs.pending;
  return (
    <Box gap={1}>
      <Text color={theme.borderDim}>│</Text>
      <Text color={color}>{glyph}</Text>
      <Text color={theme.fgMuted}>{st.title.slice(0, INNER_WIDTH - 3)}</Text>
    </Box>
  );
}

type Props = {
  state: AppState;
  submitting: boolean;
};

export function TaskPanel({ state, submitting }: Props): React.JSX.Element {
  const lc = state.task.lifecycle ?? undefined;
  const isActive = submitting || (lc !== undefined && ACTIVE_STATES.has(lc));
  const spinner = useSpinner(isActive);
  const lcColor = lifecycleColor(lc);

  const label = lc ?? "idle";
  const statusGlyph = isActive ? spinner
    : lc === "completed" ? glyphs.ok
    : lc === "failed" ? glyphs.fail
    : "·";

  const taskTitle = state.task.title ?? undefined;

  return (
    <Box flexDirection="column" width={PANEL_WIDTH} borderStyle="single" borderColor={theme.borderDim} paddingX={1}>
      <Text color={theme.fgDim}>Tasks</Text>
      <Text color={theme.borderDim}>{"─".repeat(INNER_WIDTH)}</Text>

      {/* Current task status */}
      <Box gap={1}>
        <Text color={lcColor}>{statusGlyph}</Text>
        <Text color={lcColor}>{label}</Text>
      </Box>
      {taskTitle && (
        <Text color={theme.fgMuted}>{taskTitle.slice(0, INNER_WIDTH)}</Text>
      )}

      {/* Subtasks */}
      {state.subtasks.length > 0 && (
        <>
          <Text> </Text>
          <Text color={theme.fgDim}>sub-agents</Text>
          <Text color={theme.borderDim}>{"─".repeat(INNER_WIDTH)}</Text>
          {state.subtasks.slice(-6).map((st) => (
            <SubtaskRow key={st.id} st={st} />
          ))}
        </>
      )}
    </Box>
  );
}
