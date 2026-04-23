import { Box, Text, useApp, useInput } from "ink";
import { useEffect, useMemo, useState } from "react";
import type { AppState, Store } from "@nexus-v1/state-store";
import { designTokens } from "@nexus-v1/design-system";

type AppProps = {
  store: Store;
  onSubmit(text: string): Promise<void>;
  onResolvePermission(decision: "allow" | "deny"): void;
  onApplyReview(reviewId: string): Promise<void>;
  onRevertReview(reviewId: string): Promise<void>;
};

function Section(props: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={designTokens.color.borderSubtle} paddingX={1} paddingY={0}>
      <Text color={designTokens.color.textSecondary}>{props.title}</Text>
      {props.children}
    </Box>
  );
}

function appendInput(buffer: string, input: string): string {
  return `${buffer}${input}`;
}

export function App({ store, onSubmit, onResolvePermission, onApplyReview, onRevertReview }: AppProps): React.JSX.Element {
  const { exit } = useApp();
  const [state, setState] = useState<AppState>(() => store.getState());
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => store.subscribe(setState), [store]);

  const recentMessages = state.messages.slice(-4);
  const recentHistory = state.history.slice(-4);
  const pendingApproval = state.approval.pending;
  const reviewSummary = state.review.active
    ? `${state.review.active.items.length} pending change(s)`
    : "No pending review changes.";
  const taskSummary = state.task.summary ?? "No active task summary.";
  const taskTitle = state.task.title ?? "No task started yet.";

  const statusLine = useMemo(() => {
    if (submitting) return "Working… streaming query events";
    if (state.task.lifecycle === "failed") return state.task.summary ?? "Last task failed.";
    if (state.task.lifecycle === "completed") return "Last task completed.";
    return "Type a prompt and press Enter to run the first V1 query flow.";
  }, [state.task.lifecycle, state.task.summary, submitting]);

  useInput((value, key) => {
    if (key.ctrl && value === "c") {
      exit();
      return;
    }

    if (pendingApproval) {
      if (value.toLowerCase() === "y") {
        onResolvePermission("allow");
      } else if (value.toLowerCase() === "n") {
        onResolvePermission("deny");
      }
      return;
    }

    if (state.review.active && !submitting) {
      if (value.toLowerCase() === "a") {
        void onApplyReview(state.review.active.reviewId);
        return;
      }
      if (value.toLowerCase() === "r") {
        void onRevertReview(state.review.active.reviewId);
        return;
      }
    }

    if (submitting) return;

    if (key.return) {
      const text = input.trim();
      if (!text) return;
      setSubmitting(true);
      void onSubmit(text)
        .catch(() => {
          // Task failure is reflected through event stream; avoid double-printing here.
        })
        .finally(() => {
          setSubmitting(false);
          setInput("");
        });
      return;
    }

    if (key.backspace || key.delete) {
      setInput((current) => current.slice(0, -1));
      return;
    }

    if (key.escape) {
      setInput("");
      return;
    }

    if (!key.ctrl && !key.meta && value) {
      setInput((current) => appendInput(current, value));
    }
  });

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1}>
      <Box justifyContent="space-between" marginBottom={1}>
        <Box flexDirection="column">
          <Text bold color={designTokens.color.textPrimary}>
            Nexus V1
          </Text>
          <Text color={designTokens.color.textSecondary}>
            Terminal UI shell · Phase 3 interactive bootstrap
          </Text>
        </Box>
        <Box flexDirection="column" alignItems="flex-end">
          <Text color={designTokens.color.textSecondary}>Focus: {state.focus}</Text>
          <Text color={designTokens.color.textSecondary}>Task: {state.task.lifecycle ?? "idle"}</Text>
        </Box>
      </Box>

      <Box flexDirection="column" gap={1}>
        <Section title="Task strip">
          <Text color={designTokens.color.textPrimary}>{taskTitle}</Text>
          <Text color={designTokens.color.textSecondary}>
            {state.task.lifecycle ?? "idle"} · {taskSummary}
          </Text>
        </Section>

        <Section title="Messages">
          {recentMessages.length === 0 ? (
            <Text color={designTokens.color.textPrimary}>No assistant output yet.</Text>
          ) : (
            <Box flexDirection="column">
              {recentMessages.map((message, index) => (
                <Box key={message.id} marginBottom={index === recentMessages.length - 1 ? 0 : 1}>
                  <Text color={designTokens.color.textSecondary}>
                    {message.role === "user" ? "You" : message.role === "assistant" ? "Nexus" : "System"}
                  </Text>
                  <Text color={message.completed ? designTokens.color.textPrimary : designTokens.color.textSecondary}>
                    {message.text || "Streaming..."}
                  </Text>
                </Box>
              ))}
            </Box>
          )}
        </Section>

        <Section title="History">
          {recentHistory.length === 0 ? (
            <Text color={designTokens.color.textPrimary}>No session history yet.</Text>
          ) : (
            <Box flexDirection="column">
              {recentHistory.map((entry, index) => (
                <Box key={`${entry.kind}-${entry.label}-${index}`} marginBottom={index === recentHistory.length - 1 ? 0 : 1}>
                  <Text color={designTokens.color.textSecondary}>{entry.label}</Text>
                  <Text color={designTokens.color.textPrimary}>{entry.detail}</Text>
                </Box>
              ))}
            </Box>
          )}
        </Section>

        <Section title="Review changes">
          <Text color={designTokens.color.textPrimary}>{reviewSummary}</Text>
          {state.review.active ? (
            <Box flexDirection="column">
              {state.review.active.items.slice(0, 3).map((item) => (
                <Text key={item.id} color={designTokens.color.textSecondary}>
                  {item.path} · +{item.insertions} -{item.deletions}
                </Text>
              ))}
              <Text color={designTokens.color.textSecondary}>A accepts · R reverts</Text>
            </Box>
          ) : null}
        </Section>

        <Section title="Approval">
          {pendingApproval ? (
            <Box flexDirection="column">
              <Text color={designTokens.color.textPrimary}>{pendingApproval.toolName}</Text>
              <Text color={designTokens.color.textSecondary}>{pendingApproval.summary}</Text>
              <Text color={designTokens.color.textSecondary}>Y allow · N deny</Text>
            </Box>
          ) : (
            <Text color={designTokens.color.textPrimary}>
              {state.approval.lastDecision
                ? `Last decision: ${state.approval.lastDecision.decision}`
                : "No pending approval request."}
            </Text>
          )}
        </Section>

        <Section title="Composer">
          <Text color={designTokens.color.textPrimary}>{input || "Ask Nexus V1..."}</Text>
          <Text color={designTokens.color.textSecondary}>
            Enter to submit · Esc clears · Ctrl+C exits
          </Text>
        </Section>
      </Box>

      <Box marginTop={1} justifyContent="space-between">
        <Text color={designTokens.color.textSecondary}>
          Session: {state.session.projectId ?? "unbound-project"}
        </Text>
        <Text color={designTokens.color.textSecondary}>{statusLine}</Text>
      </Box>
    </Box>
  );
}
