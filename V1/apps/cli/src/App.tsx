import { Box, Text, useApp, useInput } from "ink";
import { useEffect, useMemo, useState } from "react";
import type { AppState, Store } from "@nexus-v1/state-store";
import { designTokens } from "@nexus-v1/design-system";

type AppProps = {
  store: Store;
  onSubmit(text: string): Promise<void>;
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

export function App({ store, onSubmit }: AppProps): React.JSX.Element {
  const { exit } = useApp();
  const [state, setState] = useState<AppState>(() => store.getState());
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => store.subscribe(setState), [store]);

  const messagePreview = state.messages.at(-1)?.text || "No assistant output yet.";
  const reviewSummary = state.review.active
    ? `${state.review.active.items.length} pending change(s)`
    : "No pending review changes.";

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
        <Section title="Messages">
          <Text color={designTokens.color.textPrimary}>{messagePreview}</Text>
        </Section>

        <Section title="Review changes">
          <Text color={designTokens.color.textPrimary}>{reviewSummary}</Text>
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
