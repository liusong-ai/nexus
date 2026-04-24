import { Box, useApp, useInput } from "ink";
import { useEffect, useState } from "react";
import type { AppState, Store } from "@nexus-v1/state-store";
import type { PermissionScope } from "@nexus-v1/permission-pipeline";
import { TopBar } from "./ui/TopBar.js";
import { BottomBar } from "./ui/BottomBar.js";
import { Prompt } from "./ui/Prompt.js";
import { IdleScreen } from "./ui/IdleScreen.js";
import { MessagesPane } from "./ui/MessagesPane.js";
import { PermissionGate } from "./ui/PermissionGate.js";
import { ReviewPane } from "./ui/ReviewPane.js";
import { ActivityStrip } from "./ui/ActivityStrip.js";
import { HelpPane } from "./ui/HelpPane.js";
import { TaskPanel } from "./ui/TaskPanel.js";

export type QueryMode = "chat" | "plan" | "agent";

type AppProps = {
  store: Store;
  modelId?: string;
  runtimeLabel?: string;
  onSubmit(text: string, mode: QueryMode): Promise<void>;
  onInterrupt(): void;
  onClear(): void;
  onResolvePermission(decision: "allow" | "deny", scope?: PermissionScope): void;
  onPreviewReview(reviewId: string, itemId: string): void;
  onApplyReview(reviewId: string, itemIds?: string[]): Promise<void>;
  onRevertReview(reviewId: string, itemIds?: string[]): Promise<void>;
};

const SLASH_CMDS: Record<string, string> = {
  "/help":  "Commands: /plan /chat /agent /clear /help",
  "/plan":  "Switched to plan mode.",
  "/chat":  "Switched to chat mode.",
  "/agent": "Switched to agent mode.",
  "/clear": "",
};

export function App({
  store,
  modelId,
  runtimeLabel,
  onSubmit,
  onInterrupt,
  onClear,
  onResolvePermission,
  onPreviewReview,
  onApplyReview,
  onRevertReview,
}: AppProps): React.JSX.Element {
  const { exit } = useApp();
  const [state, setState] = useState<AppState>(() => store.getState());
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [mode, setMode] = useState<QueryMode>("chat");
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => store.subscribe(setState), [store]);

  const pendingApproval = state.approval.pending;
  const activeReview = state.review.active;
  const hasMessages = state.messages.length > 0;

  const handleSlashCommand = (text: string): boolean => {
    const cmd = text.split(/\s+/)[0]?.toLowerCase() ?? "";
    if (!(cmd in SLASH_CMDS)) return false;

    if (cmd === "/plan") { setMode("plan"); return true; }
    if (cmd === "/chat") { setMode("chat"); return true; }
    if (cmd === "/agent") { setMode("agent"); return true; }
    if (cmd === "/clear") { onClear(); return true; }
    if (cmd === "/help") { setShowHelp(true); return true; }
    return false;
  };

  useInput((value, key) => {
    if (key.ctrl && value === "c") { exit(); return; }

    if (showHelp) { setShowHelp(false); return; }

    if (pendingApproval) {
      const lower = value.toLowerCase();
      if (lower === "y") { onResolvePermission("allow"); return; }
      if (lower === "t") { onResolvePermission("allow", "task"); return; }
      if (lower === "s") { onResolvePermission("allow", "session"); return; }
      if (lower === "w") { onResolvePermission("allow", "workspace"); return; }
      if (lower === "n") { onResolvePermission("deny"); return; }
      return;
    }

    if (activeReview && !submitting) {
      if (value === "j" || key.downArrow) {
        const items = activeReview.items;
        const cur = items.findIndex((item) => item.id === state.review.selectedItemId);
        const next = items[(cur >= 0 ? cur + 1 : 0) % items.length];
        if (next) onPreviewReview(activeReview.reviewId, next.id);
        return;
      }
      if (value === "k" || key.upArrow) {
        const items = activeReview.items;
        const cur = items.findIndex((item) => item.id === state.review.selectedItemId);
        const next = items[(cur >= 0 ? (cur - 1 + items.length) % items.length : 0)];
        if (next) onPreviewReview(activeReview.reviewId, next.id);
        return;
      }
      if (value === "A") { void onApplyReview(activeReview.reviewId); return; }
      if (value === "R") { void onRevertReview(activeReview.reviewId); return; }
      if (value === "a") {
        void onApplyReview(activeReview.reviewId, state.review.selectedItemId ? [state.review.selectedItemId] : undefined);
        return;
      }
      if (value === "r") {
        void onRevertReview(activeReview.reviewId, state.review.selectedItemId ? [state.review.selectedItemId] : undefined);
        return;
      }
    }

    if (key.escape) {
      if (submitting) { onInterrupt(); setSubmitting(false); }
      setInput("");
      return;
    }

    if (submitting) return;

    if (key.return) {
      const text = input.trim();
      if (!text) return;

      // Handle TUI-level slash commands before sending to engine.
      if (text.startsWith("/") && handleSlashCommand(text)) {
        setInput("");
        return;
      }

      setSubmitting(true);
      void onSubmit(text, mode)
        .catch(() => { /* failures reflected via event stream */ })
        .finally(() => {
          setSubmitting(false);
          setInput("");
        });
      return;
    }

    if (key.backspace || key.delete) { setInput((prev) => prev.slice(0, -1)); return; }
    if (!key.ctrl && !key.meta && value) { setInput((prev) => prev + value); }
  });

  const showIdle = !hasMessages && !submitting && !pendingApproval && !activeReview;
  const showPermission = Boolean(pendingApproval);

  return (
    <Box flexDirection="column">
      <TopBar state={state} {...(modelId !== undefined ? { modelId } : {})} />

      <Box flexGrow={1}>
        {showHelp ? (
          <HelpPane />
        ) : (
          <>
            <Box flexDirection="column" flexGrow={1}>
              {showIdle && <IdleScreen {...(runtimeLabel !== undefined ? { runtimeLabel } : {})} />}
              {!showIdle && !showPermission && <MessagesPane state={state} />}
              {!showIdle && !showPermission && state.activityLog.length > 0 && (
                <ActivityStrip entries={state.activityLog} submitting={submitting} />
              )}
              {showPermission && pendingApproval && <PermissionGate request={pendingApproval} />}
              {activeReview && !showPermission && <ReviewPane review={state.review} />}
            </Box>
            {!showIdle && (
              <TaskPanel state={state} submitting={submitting} />
            )}
          </>
        )}
      </Box>

      <Prompt input={input} submitting={submitting} mode={mode} />
      <BottomBar state={state} submitting={submitting} messageCount={state.messages.length} />
    </Box>
  );
}
