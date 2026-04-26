import { Box, useApp, useInput } from "ink";
import { useEffect, useState } from "react";
import type { AppState, Store } from "@nexus-v1/state-store";
import type { PermissionScope } from "@nexus-v1/permission-pipeline";
import { setTheme, currentThemeName, THEME_NAMES, type ThemeName } from "@nexus-v1/design-system";
import { TopBar } from "./ui/TopBar.js";
import { BottomBar, type RagStatus } from "./ui/BottomBar.js";
import { Prompt } from "./ui/Prompt.js";
import { IdleScreen } from "./ui/IdleScreen.js";
import { MessagesPane } from "./ui/MessagesPane.js";
import { PermissionGate } from "./ui/PermissionGate.js";
import { ReviewPane } from "./ui/ReviewPane.js";
import { ActivityStrip } from "./ui/ActivityStrip.js";
import { TaskPanel } from "./ui/TaskPanel.js";
import { HelpPane } from "./ui/HelpPane.js";
import { ModelPicker, type ModelOption } from "./ui/ModelPicker.js";
import type { Skill } from "./skills.js";

export type QueryMode = "chat" | "plan" | "agent";

type AppProps = {
  store: Store;
  modelId?: string;
  runtimeLabel?: string;
  version?: string;
  availableModels?: ModelOption[];
  contextLengthTokens?: number;
  ragStatus?: RagStatus;
  ragProgress?: { done: number; total: number } | undefined;
  skills?: Skill[];
  onSubmit(text: string, mode: QueryMode, skillPrompt?: string): Promise<void>;
  onInterrupt(): void;
  onClear(): void;
  onListSessions(restoreIndex?: number): Promise<void>;
  onReindex?(): Promise<void>;
  onModelSwitch?(option: ModelOption): void;
  onResolvePermission(decision: "allow" | "deny", scope?: PermissionScope): void;
  onPreviewReview(reviewId: string, itemId: string): void;
  onApplyReview(reviewId: string, itemIds?: string[]): Promise<void>;
  onRevertReview(reviewId: string, itemIds?: string[]): Promise<void>;
};

const SLASH_CMDS: Record<string, string> = {
  "/help":     "Commands: /plan /chat /agent /clear /theme /model /sessions /skill /index /help",
  "/plan":     "Switched to plan mode.",
  "/chat":     "Switched to chat mode.",
  "/agent":    "Switched to agent mode.",
  "/clear":    "",
  "/theme":    "",
  "/model":    "",
  "/sessions": "",
  "/skill":    "",
  "/index":    "",
};

const SLASH_CMDS_LIST: Array<{ cmd: string; desc: string }> = [
  { cmd: "/chat",     desc: "switch to chat mode" },
  { cmd: "/agent",    desc: "switch to agent mode (tool use)" },
  { cmd: "/plan",     desc: "switch to plan mode" },
  { cmd: "/model",    desc: "switch active model at runtime" },
  { cmd: "/theme",    desc: "cycle theme — midnight, nord, ember, smoke" },
  { cmd: "/sessions", desc: "list recent saved sessions" },
  { cmd: "/clear",    desc: "clear conversation history" },
  { cmd: "/skill",    desc: "use a skill template" },
  { cmd: "/index",    desc: "rebuild RAG index for current workspace" },
  { cmd: "/help",     desc: "show command list" },
];

export function App({
  store,
  modelId: initialModelId,
  runtimeLabel,
  version,
  availableModels = [],
  contextLengthTokens,
  ragStatus,
  ragProgress,
  skills = [],
  onSubmit,
  onInterrupt,
  onClear,
  onListSessions,
  onReindex,
  onModelSwitch,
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
  const [, setThemeTick] = useState(0);
  const [reviewScroll, setReviewScroll] = useState(0);
  const [activeModelId, setActiveModelId] = useState(initialModelId);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [modelPickerCursor, setModelPickerCursor] = useState(0);
  const [suggestionCursor, setSuggestionCursor] = useState(0);
  const [activeSkill, setActiveSkill] = useState<Skill | null>(null);

  // Top-level command list: built-ins only. Skills live under /skill <name>.
  const allCmds = SLASH_CMDS_LIST.map((c) => ({ ...c, skill: undefined as Skill | undefined }));

  // Derived suggestion list:
  //   "/skill <prefix>" → show matching skills as sub-commands
  //   "/<anything>"     → filter top-level built-ins
  const skillSubMode = !submitting && input.startsWith("/skill ");
  const suggestions = !submitting && input.startsWith("/")
    ? skillSubMode
      ? skills
          .filter((s) => s.name.startsWith(input.slice(7).trimStart()))
          .map((s) => ({ cmd: `/skill ${s.name}`, desc: s.description, skill: s }))
      : allCmds.filter(({ cmd }) => cmd.startsWith(input.toLowerCase()))
    : [];

  useEffect(() => store.subscribe(setState), [store]);

  const pendingApproval = state.approval.pending;
  const activeReview = state.review.active;
  const hasMessages = state.messages.length > 0;

  // Returns:
  //   "consumed"  — handled, caller should clear input
  //   "sub-menu"  — handled by entering skill sub-menu, caller must NOT clear input
  //   false       — not handled
  const handleSlashCommand = (text: string, skill?: Skill): "consumed" | "sub-menu" | false => {
    if (skill) {
      setActiveSkill(skill);
      return "consumed";
    }
    const parts = text.split(/\s+/);
    const cmd = parts[0]?.toLowerCase() ?? "";

    // /skill <name> → activate named skill directly
    // /skill        → enter sub-menu mode (set input to "/skill ")
    if (cmd === "/skill") {
      const skillArg = parts[1];
      if (skillArg) {
        const matched = skills.find((s) => s.name === skillArg);
        if (matched) { setActiveSkill(matched); return "consumed"; }
        return false;
      }
      setInput("/skill ");
      setSuggestionCursor(0);
      return "sub-menu";
    }

    if (!(cmd in SLASH_CMDS)) return false;
    if (cmd === "/plan") { setMode("plan"); return "consumed"; }
    if (cmd === "/chat") { setMode("chat"); return "consumed"; }
    if (cmd === "/agent") { setMode("agent"); return "consumed"; }
    if (cmd === "/clear") { onClear(); return "consumed"; }
    if (cmd === "/help") { setShowHelp(true); return "consumed"; }
    if (cmd === "/sessions") {
      const n = parts[1] ? parseInt(parts[1], 10) : undefined;
      void onListSessions(Number.isFinite(n) && n! > 0 ? n : undefined);
      return "consumed";
    }
    if (cmd === "/theme") {
      const arg = parts[1]?.toLowerCase();
      if (arg && (THEME_NAMES as readonly string[]).includes(arg)) {
        setTheme(arg as ThemeName);
      } else {
        const idx = THEME_NAMES.indexOf(currentThemeName);
        setTheme(THEME_NAMES[(idx + 1) % THEME_NAMES.length]!);
      }
      setThemeTick((n) => n + 1);
      return "consumed";
    }
    if (cmd === "/model") {
      if (availableModels.length > 0) {
        const currentIdx = availableModels.findIndex((m) => m.modelId === activeModelId);
        setModelPickerCursor(currentIdx >= 0 ? currentIdx : 0);
        setShowModelPicker(true);
      }
      return "consumed";
    }
    if (cmd === "/index") { void onReindex?.(); return "consumed"; }
    return false;
  };

  useInput((value, key) => {
    if (key.ctrl && value === "c") { exit(); return; }

    if (showModelPicker) {
      // ModelPicker handles its own useInput; just let Escape bubble for safety
      if (key.escape) { setShowModelPicker(false); }
      return;
    }

    if (showHelp) { setShowHelp(false); return; }

    // Slash command suggestions: ↑↓/Tab navigate, Enter execute selected, Esc dismiss.
    if (suggestions.length > 0) {
      if (key.upArrow) {
        setSuggestionCursor((c) => (c - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (key.downArrow || key.tab) {
        setSuggestionCursor((c) => (c + 1) % suggestions.length);
        return;
      }
      if (key.return) {
        const selected = suggestions[suggestionCursor] ?? suggestions[0];
        if (selected) {
          const result = handleSlashCommand(selected.cmd, selected.skill);
          if (result !== "sub-menu") setInput("");
          setSuggestionCursor(0);
        }
        return;
      }
      if (key.escape) {
        setInput("");
        setSuggestionCursor(0);
        return;
      }
    }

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
      // j/k and arrow keys scroll the diff content
      if (value === "j" || key.downArrow) {
        setReviewScroll((prev) => prev + 3);
        return;
      }
      if (value === "k" || key.upArrow) {
        setReviewScroll((prev) => Math.max(0, prev - 3));
        return;
      }
      // [ and ] navigate between files
      if (value === "]") {
        const items = activeReview.items;
        const cur = items.findIndex((item) => item.id === state.review.selectedItemId);
        const next = items[(cur >= 0 ? cur + 1 : 0) % items.length];
        if (next) { onPreviewReview(activeReview.reviewId, next.id); setReviewScroll(0); }
        return;
      }
      if (value === "[") {
        const items = activeReview.items;
        const cur = items.findIndex((item) => item.id === state.review.selectedItemId);
        const next = items[(cur >= 0 ? (cur - 1 + items.length) % items.length : 0)];
        if (next) { onPreviewReview(activeReview.reviewId, next.id); setReviewScroll(0); }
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
      if (activeSkill) { setActiveSkill(null); }
      setInput("");
      return;
    }

    if (submitting) return;

    if (key.return) {
      const text = input.trim();
      if (!text) return;

      // Handle TUI-level slash commands before sending to engine.
      if (text.startsWith("/")) {
        const result = handleSlashCommand(text);
        if (result === "consumed") { setInput(""); return; }
        if (result === "sub-menu") { return; }
      }

      const skillPrompt = activeSkill?.prompt;
      setActiveSkill(null);
      setSubmitting(true);
      void onSubmit(text, mode, skillPrompt)
        .catch(() => { /* failures reflected via event stream */ })
        .finally(() => {
          setSubmitting(false);
          setInput("");
        });
      return;
    }

    if (key.backspace || key.delete) {
      setInput((prev) => prev.slice(0, -1));
      setSuggestionCursor(0);
      return;
    }
    if (!key.ctrl && !key.meta && value) {
      setInput((prev) => prev + value);
      setSuggestionCursor(0);
    }
  });

  const showIdle = !hasMessages && !submitting && !pendingApproval && !activeReview;
  const showPermission = Boolean(pendingApproval);
  const showTaskPanel = !showIdle && !showModelPicker && !showHelp
    && (submitting || state.subtasks.length > 0 || state.task.lifecycle !== null);

  return (
    <Box flexDirection="column">
      <TopBar state={state} mode={mode} {...(activeModelId !== undefined ? { modelId: activeModelId } : {})} {...(version !== undefined ? { version } : {})} />

      <Box flexDirection="row" flexGrow={1}>
        {/* Left: main content column */}
        <Box flexDirection="column" flexGrow={1}>
          {showModelPicker ? (
            <ModelPicker
              options={availableModels}
              currentModelId={activeModelId}
              cursor={modelPickerCursor}
              onCursorChange={setModelPickerCursor}
              onSelect={(opt) => {
                setActiveModelId(opt.modelId);
                onModelSwitch?.(opt);
                setShowModelPicker(false);
              }}
              onCancel={() => setShowModelPicker(false)}
            />
          ) : showHelp ? (
            <HelpPane />
          ) : (
            <>
              {showIdle && <IdleScreen {...(runtimeLabel !== undefined ? { runtimeLabel } : {})} />}
              {!showIdle && !showPermission && (
                <MessagesPane state={state} reservedRight={showTaskPanel ? 30 : 0} />
              )}
              {!showIdle && !showPermission && state.activityLog.length > 0 && (
                <ActivityStrip entries={state.activityLog} submitting={submitting} />
              )}
              {showPermission && pendingApproval && <PermissionGate request={pendingApproval} />}
              {activeReview && !showPermission && <ReviewPane review={state.review} scrollOffset={reviewScroll} />}
            </>
          )}
        </Box>

        {/* Right: task panel — fixed width, unaffected by left content */}
        {showTaskPanel && <TaskPanel state={state} submitting={submitting} />}
      </Box>

      <Prompt input={input} submitting={submitting} suggestions={suggestions} suggestionCursor={suggestionCursor} activeSkill={activeSkill?.name} />
      <BottomBar state={state} submitting={submitting} messageCount={state.messages.length} {...(contextLengthTokens !== undefined ? { contextLengthTokens } : {})} {...(ragStatus !== undefined ? { ragStatus } : {})} {...(ragProgress !== undefined ? { ragProgress } : {})} />
    </Box>
  );
}
