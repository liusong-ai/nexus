import { Box, Text, useApp, useInput, useStdout } from "ink";
import { createElement, useEffect, useState } from "react";
import { render } from "ink";
import type { ModelProfile } from "@nexus-v1/model-routing";
import { glyphs, setTheme, THEME_NAMES, theme, type ThemeName } from "@nexus-v1/design-system";
import {
  createMLXAdapter,
  createOllamaAdapter,
  createOpenAICompatibleAdapter,
  listRuntimeModels,
  RuntimeRegistry,
  type RuntimeConfigDocument,
} from "@nexus-v1/services";
import fs from "node:fs/promises";
import path from "node:path";

// ─── Constants ───────────────────────────────────────────────────────────────

const HOME = process.env.HOME ?? process.env.USERPROFILE ?? "~";
const CONFIG_DIR = path.join(HOME, ".config", "nexus-v1");
const CONFIG_PATH = path.join(CONFIG_DIR, "runtime.json");

type RuntimeOption = {
  label: string;
  kind: "lmstudio" | "openai-compatible" | "ollama" | "mlx";
  defaultUrl: string;
  defaultKey: string;
  requiresKey: boolean;
  hint: string;
};

const RUNTIME_OPTIONS: RuntimeOption[] = [
  {
    label: "LM Studio",
    kind: "lmstudio",
    defaultUrl: "http://localhost:1234/v1",
    defaultKey: "lm-studio",
    requiresKey: false,
    hint: "Local · Start LM Studio and load a model first",
  },
  {
    label: "Ollama",
    kind: "ollama",
    defaultUrl: "http://localhost:11434",
    defaultKey: "",
    requiresKey: false,
    hint: "Local · Run `ollama serve` and pull a model first",
  },
  {
    label: "OpenAI",
    kind: "openai-compatible",
    defaultUrl: "https://api.openai.com/v1",
    defaultKey: "",
    requiresKey: true,
    hint: "Cloud · Requires an OpenAI API key (sk-...)",
  },
  {
    label: "OpenAI-compatible",
    kind: "openai-compatible",
    defaultUrl: "",
    defaultKey: "",
    requiresKey: false,
    hint: "Any server implementing the OpenAI chat completions API",
  },
  {
    label: "MLX  (Apple Silicon)",
    kind: "mlx",
    defaultUrl: "http://localhost:8080/v1",
    defaultKey: "",
    requiresKey: false,
    hint: "Local · Run `mlx_lm.server --model <id>` first",
  },
];

function runtimeId(kind: string): string {
  if (kind === "ollama") return "ollama";
  if (kind === "mlx") return "mlx";
  if (kind === "openai-compatible") return "openai-compatible";
  return kind;
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function Header({ step, total, subtitle }: { step: number; total: number; subtitle: string }): React.JSX.Element {
  const { stdout } = useStdout();
  const width = stdout?.columns ?? 60;
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Box justifyContent="space-between">
        <Text bold color={theme.accent}>NEXUS  ·  Setup</Text>
        <Text color={theme.fgDim}>step {step}/{total}</Text>
      </Box>
      <Text color={theme.border}>{"─".repeat(Math.min(width - 2, 60))}</Text>
      <Box marginTop={0}>
        <Text color={theme.fg}>{subtitle}</Text>
      </Box>
    </Box>
  );
}

function NavHint({ extra }: { extra?: string }): React.JSX.Element {
  return (
    <Box marginTop={1} gap={2}>
      <Text color={theme.fgDim}>↑↓ navigate</Text>
      <Text color={theme.fgDim}>·</Text>
      <Text color={theme.fgDim}>Enter select</Text>
      {extra && <><Text color={theme.fgDim}>·</Text><Text color={theme.fgDim}>{extra}</Text></>}
      <Text color={theme.fgDim}>·</Text>
      <Text color={theme.fgDim}>^C exit</Text>
    </Box>
  );
}

function TextInputHint(): React.JSX.Element {
  return (
    <Box marginTop={1} gap={2}>
      <Text color={theme.fgDim}>Enter confirm</Text>
      <Text color={theme.fgDim}>·</Text>
      <Text color={theme.fgDim}>^C exit</Text>
    </Box>
  );
}

// ─── Step components ──────────────────────────────────────────────────────────

type StepRuntimeProps = {
  cursor: number;
  onCursorChange(idx: number): void;
  onSelect(idx: number): void;
};

function StepRuntime({ cursor, onCursorChange, onSelect }: StepRuntimeProps): React.JSX.Element {
  useInput((_ch, key) => {
    if (key.upArrow) { onCursorChange(Math.max(0, cursor - 1)); return; }
    if (key.downArrow) { onCursorChange(Math.min(RUNTIME_OPTIONS.length - 1, cursor + 1)); return; }
    if (key.return) { onSelect(cursor); }
  });

  return (
    <Box flexDirection="column" paddingX={1}>
      <Header step={1} total={4} subtitle="Choose a runtime" />
      <Box flexDirection="column" gap={0}>
        {RUNTIME_OPTIONS.map((opt, i) => {
          const selected = i === cursor;
          return (
            <Box key={opt.label} flexDirection="column" marginBottom={0}>
              <Box gap={1}>
                <Text color={selected ? theme.accent : theme.fgDim}>{selected ? glyphs.prompt : " "}</Text>
                <Text bold={selected} color={selected ? theme.fg : theme.fgMuted}>{opt.label}</Text>
              </Box>
              <Box paddingLeft={2}>
                <Text color={theme.fgDim}>{opt.hint}</Text>
              </Box>
            </Box>
          );
        })}
      </Box>
      <NavHint />
    </Box>
  );
}

type StepTextProps = {
  step: number;
  total: number;
  label: string;
  subtitle: string;
  value: string;
  onChange(v: string): void;
  onConfirm(v: string): void;
  required?: boolean;
  password?: boolean;
};

function StepText({ step, total, label, subtitle, value, onChange, onConfirm, required = false, password = false }: StepTextProps): React.JSX.Element {
  const [error, setError] = useState("");

  useInput((char, key) => {
    if (key.ctrl) return;
    if (key.return) {
      if (required && !value.trim()) {
        setError(`${label} is required.`);
        return;
      }
      setError("");
      onConfirm(value);
      return;
    }
    if (key.backspace || key.delete) {
      onChange(value.slice(0, -1));
      setError("");
      return;
    }
    if (char) {
      onChange(value + char);
      setError("");
    }
  });

  const display = password ? "•".repeat(value.length) : value;

  return (
    <Box flexDirection="column" paddingX={1}>
      <Header step={step} total={total} subtitle={subtitle} />
      <Box gap={1}>
        <Text color={theme.fgMuted}>{label}:</Text>
        <Text color={theme.fg}>{display}</Text>
        <Text color={theme.accent}>▋</Text>
      </Box>
      {error && (
        <Box marginTop={0}>
          <Text color={theme.danger}>{error}</Text>
        </Box>
      )}
      <TextInputHint />
    </Box>
  );
}

type StepProbingProps = {
  descriptor: Parameters<typeof listRuntimeModels>[0];
  onDone(models: ReadonlyArray<{ id: string }>): void;
  onError(msg: string): void;
};

function StepProbing({ descriptor, onDone, onError }: StepProbingProps): React.JSX.Element {
  const [dots, setDots] = useState(".");

  useEffect(() => {
    const id = setInterval(() => setDots((d) => (d.length >= 3 ? "." : d + ".")), 400);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const registry = new RuntimeRegistry();
    registry.register(createOpenAICompatibleAdapter("lmstudio"));
    registry.register(createOpenAICompatibleAdapter("openai-compatible"));
    registry.register(createOllamaAdapter());
    registry.register(createMLXAdapter());

    listRuntimeModels(descriptor)
      .then(onDone)
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        onError(msg);
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Box flexDirection="column" paddingX={1}>
      <Header step={4} total={5} subtitle="Connecting to runtime" />
      <Box gap={1}>
        <Text color={theme.accent}>{dots}</Text>
        <Text color={theme.fgMuted}>Probing {descriptor.baseUrl}</Text>
      </Box>
    </Box>
  );
}

type StepModelSelectProps = {
  models: ReadonlyArray<{ id: string }>;
  cursor: number;
  onCursorChange(idx: number): void;
  onSelect(modelId: string): void;
};

function StepModelSelect({ models, cursor, onCursorChange, onSelect }: StepModelSelectProps): React.JSX.Element {
  const display = models.slice(0, 12);

  useInput((_ch, key) => {
    if (key.upArrow) { onCursorChange(Math.max(0, cursor - 1)); return; }
    if (key.downArrow) { onCursorChange(Math.min(display.length - 1, cursor + 1)); return; }
    if (key.return) {
      const m = display[cursor];
      if (m) onSelect(m.id);
    }
  });

  return (
    <Box flexDirection="column" paddingX={1}>
      <Header step={5} total={5} subtitle="Select default model" />
      <Box marginBottom={1}>
        <Text color={theme.success}>{glyphs.ok}  Connected — {models.length} model{models.length !== 1 ? "s" : ""} found</Text>
      </Box>
      <Box flexDirection="column">
        {display.map((m, i) => {
          const sel = i === cursor;
          return (
            <Box key={m.id} gap={1}>
              <Text color={sel ? theme.accent : theme.fgDim}>{sel ? glyphs.prompt : " "}</Text>
              <Text color={sel ? theme.fg : theme.fgMuted}>{m.id}</Text>
            </Box>
          );
        })}
        {models.length > 12 && (
          <Text color={theme.fgDim}>  ··· {models.length - 12} more</Text>
        )}
      </Box>
      <NavHint />
    </Box>
  );
}

type StepDoneProps = {
  configPath: string;
  runtimeLabel: string;
  baseUrl: string;
  modelId: string;
  themeName: ThemeName;
};

function StepDone({ configPath, runtimeLabel, baseUrl, modelId, themeName }: StepDoneProps): React.JSX.Element {
  return (
    <Box flexDirection="column" paddingX={1}>
      <Header step={6} total={6} subtitle="Setup complete" />
      <Box flexDirection="column" gap={0}>
        <Box gap={2}>
          <Text color={theme.success}>{glyphs.ok}</Text>
          <Text color={theme.fgMuted}>Config saved</Text>
          <Text color={theme.fg}>{configPath}</Text>
        </Box>
        <Box gap={2}>
          <Text color={theme.success}>{glyphs.ok}</Text>
          <Text color={theme.fgMuted}>Runtime</Text>
          <Text color={theme.fg}>{runtimeLabel}  ({baseUrl})</Text>
        </Box>
        {modelId && (
          <Box gap={2}>
            <Text color={theme.success}>{glyphs.ok}</Text>
            <Text color={theme.fgMuted}>Default model</Text>
            <Text color={theme.fg}>{modelId}</Text>
          </Box>
        )}
        <Box gap={2}>
          <Text color={theme.success}>{glyphs.ok}</Text>
          <Text color={theme.fgMuted}>Theme</Text>
          <Text color={theme.fg}>{themeName}</Text>
        </Box>
      </Box>
      <Box marginTop={1}>
        <Text color={theme.fgDim}>Starting TUI…</Text>
      </Box>
    </Box>
  );
}

// ─── Profile assignment step ──────────────────────────────────────────────────

export type ProfileRow = {
  profile: ModelProfile;
  label: string;
  hint: string;
  modelId: string;
};

const PROFILE_ROWS_TEMPLATE: Omit<ProfileRow, "modelId">[] = [
  { profile: "fallback-general", label: "default",  hint: "Used for /chat mode and as fallback" },
  { profile: "planner",          label: "planner",  hint: "Used for /plan mode — complex reasoning" },
  { profile: "coder",            label: "coder",    hint: "Used for /agent mode — code & tools" },
];

type StepProfileAssignProps = {
  models: ReadonlyArray<{ id: string }>;
  rows: ProfileRow[];
  rowCursor: number;
  onRowCursorChange(idx: number): void;
  onModelCycle(rowIdx: number, dir: 1 | -1): void;
  onConfirm(rows: ProfileRow[]): void;
  onSkip(): void;
};

function StepProfileAssign({ models, rows, rowCursor, onRowCursorChange, onModelCycle, onConfirm, onSkip }: StepProfileAssignProps): React.JSX.Element {
  useInput((_ch, key) => {
    if (key.tab || key.escape) { onSkip(); return; }
    if (key.upArrow) { onRowCursorChange(Math.max(0, rowCursor - 1)); return; }
    if (key.downArrow) { onRowCursorChange(Math.min(rows.length - 1, rowCursor + 1)); return; }
    if (key.leftArrow) { onModelCycle(rowCursor, -1); return; }
    if (key.rightArrow) { onModelCycle(rowCursor, 1); return; }
    if (key.return) { onConfirm(rows); return; }
  });

  return (
    <Box flexDirection="column" paddingX={1}>
      <Header step={6} total={6} subtitle="Assign models to profiles (optional)" />
      <Box marginBottom={1}>
        <Text color={theme.fgDim}>↑↓ row · ←/→ cycle model · Enter confirm · Tab skip</Text>
      </Box>
      <Box flexDirection="column">
        {rows.map((row, i) => {
          const sel = i === rowCursor;
          const modelIdx = models.findIndex((m) => m.id === row.modelId);
          const total = models.length;
          return (
            <Box key={row.profile} flexDirection="column" marginBottom={0}>
              <Box gap={1}>
                <Text color={sel ? theme.accent : theme.fgDim}>{sel ? glyphs.prompt : " "}</Text>
                <Box width={9}>
                  <Text bold={sel} color={sel ? theme.fg : theme.fgMuted}>{row.label}</Text>
                </Box>
                <Text color={sel ? theme.fg : theme.fgDim}>{row.modelId}</Text>
                {sel && total > 1 && (
                  <Text color={theme.fgDim}> ← {modelIdx + 1}/{total} →</Text>
                )}
              </Box>
              <Box paddingLeft={3}>
                <Text color={theme.fgDim}>{row.hint}</Text>
              </Box>
            </Box>
          );
        })}
      </Box>
      <Box marginTop={1}>
        <Text color={theme.fgDim}>
          All profiles default to the primary model.
          {" "}<Text color={theme.fgMuted}>Assign different models for specialized tasks.</Text>
        </Text>
      </Box>
    </Box>
  );
}

// ─── Timeout selection step ──────────────────────────────────────────────────

const TIMEOUT_OPTIONS: Array<{ sec: number; label: string }> = [
  { sec: 15,  label: "15 s  — fast local GPU, rarely hangs" },
  { sec: 30,  label: "30 s  — typical local inference" },
  { sec: 45,  label: "45 s  — default, safe for most setups" },
  { sec: 60,  label: "60 s  — slow hardware or large models" },
  { sec: 90,  label: "90 s  — very large models (>30 B)" },
  { sec: 120, label: "120 s — offline / CPU-only inference" },
];
const DEFAULT_TIMEOUT_IDX = 2; // 45 s

type StepTimeoutProps = {
  cursor: number;
  onCursorChange(idx: number): void;
  onConfirm(sec: number): void;
  onSkip(): void;
};

function StepTimeoutSelect({ cursor, onCursorChange, onConfirm, onSkip }: StepTimeoutProps): React.JSX.Element {
  useInput((_ch, key) => {
    if (key.tab || key.escape) { onSkip(); return; }
    if (key.upArrow) { onCursorChange(Math.max(0, cursor - 1)); return; }
    if (key.downArrow) { onCursorChange(Math.min(TIMEOUT_OPTIONS.length - 1, cursor + 1)); return; }
    if (key.return) {
      const opt = TIMEOUT_OPTIONS[cursor];
      if (opt) onConfirm(opt.sec);
    }
  });

  return (
    <Box flexDirection="column" paddingX={1}>
      <Header step={7} total={7} subtitle="Stream idle timeout" />
      <Box marginBottom={1}>
        <Text color={theme.fgDim}>How long to wait if the model stops producing tokens before treating it as hung.</Text>
      </Box>
      <Box flexDirection="column">
        {TIMEOUT_OPTIONS.map((opt, i) => {
          const sel = i === cursor;
          return (
            <Box key={opt.sec} gap={1}>
              <Text color={sel ? theme.accent : theme.fgDim}>{sel ? glyphs.prompt : " "}</Text>
              <Text bold={sel} color={sel ? theme.fg : theme.fgMuted}>{opt.label}</Text>
            </Box>
          );
        })}
      </Box>
      <NavHint extra="Tab skip (use default)" />
    </Box>
  );
}

// ─── Context length selection step ───────────────────────────────────────────

const CTX_OPTIONS: Array<{ tokens: number; label: string }> = [
  { tokens: 2_048,   label: "2k    — tiny, fastest, minimal VRAM" },
  { tokens: 4_096,   label: "4k    — common default for 7B models" },
  { tokens: 8_192,   label: "8k    — balanced (recommended for most)" },
  { tokens: 16_384,  label: "16k   — extended, needs more VRAM" },
  { tokens: 32_768,  label: "32k   — large context window" },
  { tokens: 65_536,  label: "64k   — very large (≥16 GB VRAM)" },
  { tokens: 131_072, label: "128k  — frontier-class models" },
  { tokens: 196_608, label: "192k  — extended frontier (≥48 GB VRAM)" },
  { tokens: 262_144, label: "256k  — maximum, capable local models" },
];
const DEFAULT_CTX_IDX = 2; // 8k

type StepCtxProps = {
  cursor: number;
  onCursorChange(idx: number): void;
  onConfirm(tokens: number): void;
  onSkip(): void;
};

function StepCtxSelect({ cursor, onCursorChange, onConfirm, onSkip }: StepCtxProps): React.JSX.Element {
  useInput((_ch, key) => {
    if (key.tab || key.escape) { onSkip(); return; }
    if (key.upArrow) { onCursorChange(Math.max(0, cursor - 1)); return; }
    if (key.downArrow) { onCursorChange(Math.min(CTX_OPTIONS.length - 1, cursor + 1)); return; }
    if (key.return) {
      const opt = CTX_OPTIONS[cursor];
      if (opt) onConfirm(opt.tokens);
    }
  });

  return (
    <Box flexDirection="column" paddingX={1}>
      <Header step={6} total={8} subtitle="Context window size" />
      <Box marginBottom={1}>
        <Text color={theme.fgDim}>Match the context length loaded in your inference server for accurate ctx% tracking.</Text>
      </Box>
      <Box flexDirection="column">
        {CTX_OPTIONS.map((opt, i) => {
          const sel = i === cursor;
          return (
            <Box key={opt.tokens} gap={1}>
              <Text color={sel ? theme.accent : theme.fgDim}>{sel ? glyphs.prompt : " "}</Text>
              <Text bold={sel} color={sel ? theme.fg : theme.fgMuted}>{opt.label}</Text>
            </Box>
          );
        })}
      </Box>
      <NavHint extra="Tab skip (use 8k default)" />
    </Box>
  );
}

// ─── Wizard state machine ─────────────────────────────────────────────────────

const THEME_DESCRIPTIONS: Record<ThemeName, string> = {
  midnight: "Dark blue — default, easy on the eyes",
  nord:     "Arctic blue — cool, muted palette",
  ember:    "Warm amber — high contrast warm tones",
  smoke:    "Neutral grey — minimal, distraction-free",
};

type StepThemeProps = {
  cursor: number;
  onCursorChange(idx: number): void;
  onSelect(name: ThemeName): void;
};

function StepTheme({ cursor, onCursorChange, onSelect }: StepThemeProps): React.JSX.Element {
  useInput((_ch, key) => {
    if (key.upArrow) { onCursorChange(Math.max(0, cursor - 1)); return; }
    if (key.downArrow) { onCursorChange(Math.min(THEME_NAMES.length - 1, cursor + 1)); return; }
    if (key.return) {
      const name = THEME_NAMES[cursor];
      if (name) onSelect(name);
    }
  });

  // Live preview — update theme on cursor change
  useEffect(() => {
    const name = THEME_NAMES[cursor];
    if (name) setTheme(name);
  }, [cursor]);

  return (
    <Box flexDirection="column" paddingX={1}>
      <Header step={3} total={5} subtitle="Choose a theme" />
      <Box flexDirection="column" gap={0}>
        {THEME_NAMES.map((name, i) => {
          const sel = i === cursor;
          return (
            <Box key={name} gap={1}>
              <Text color={sel ? theme.accent : theme.fgDim}>{sel ? glyphs.prompt : " "}</Text>
              <Box width={10}>
                <Text bold={sel} color={sel ? theme.fg : theme.fgMuted}>{name}</Text>
              </Box>
              <Text color={theme.fgDim}>{THEME_DESCRIPTIONS[name]}</Text>
            </Box>
          );
        })}
      </Box>
      <NavHint extra="live preview" />
    </Box>
  );
}

type WizardStep =
  | { id: "runtime-select" }
  | { id: "url-input"; option: RuntimeOption }
  | { id: "key-input"; option: RuntimeOption; baseUrl: string }
  | { id: "theme-select"; option: RuntimeOption; baseUrl: string; apiKey: string }
  | { id: "probing"; option: RuntimeOption; baseUrl: string; apiKey: string }
  | { id: "probe-error"; option: RuntimeOption; baseUrl: string; apiKey: string; error: string }
  | { id: "model-select"; option: RuntimeOption; baseUrl: string; apiKey: string; models: ReadonlyArray<{ id: string }> }
  | { id: "ctx-select"; option: RuntimeOption; baseUrl: string; apiKey: string; modelId: string; themeName: ThemeName; models: ReadonlyArray<{ id: string }> }
  | { id: "profile-assign"; option: RuntimeOption; baseUrl: string; apiKey: string; models: ReadonlyArray<{ id: string }>; primaryModelId: string; themeName: ThemeName; contextLengthTokens?: number }
  | { id: "timeout-select"; option: RuntimeOption; baseUrl: string; apiKey: string; modelId: string; themeName: ThemeName; profileRows?: ProfileRow[]; contextLengthTokens?: number }
  | { id: "model-input"; option: RuntimeOption; baseUrl: string; apiKey: string }
  | { id: "saving"; option: RuntimeOption; baseUrl: string; apiKey: string; modelId: string; themeName: ThemeName; profileRows?: ProfileRow[]; streamIdleTimeoutSec?: number; contextLengthTokens?: number }
  | { id: "done"; configPath: string; runtimeLabel: string; baseUrl: string; modelId: string; themeName: ThemeName };

type InitProps = {
  onComplete(): void;
};

function InitWizard({ onComplete }: InitProps): React.JSX.Element {
  const { exit } = useApp();
  const [step, setStep] = useState<WizardStep>({ id: "runtime-select" });
  const [runtimeCursor, setRuntimeCursor] = useState(0);
  const [urlInput, setUrlInput] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [themeCursor, setThemeCursor] = useState(0);
  const [modelCursor, setModelCursor] = useState(0);
  const [modelInput, setModelInput] = useState("");
  const [profileRows, setProfileRows] = useState<ProfileRow[]>([]);
  const [profileRowCursor, setProfileRowCursor] = useState(0);
  const [timeoutCursor, setTimeoutCursor] = useState(DEFAULT_TIMEOUT_IDX);
  const [ctxCursor, setCtxCursor] = useState(DEFAULT_CTX_IDX);

  // Handle Ctrl+C globally
  useInput((_ch, key) => {
    if (key.ctrl && _ch === "c") exit();
  });

  // Saving step: async write
  useEffect(() => {
    if (step.id !== "saving") return;
    const { option, baseUrl, apiKey, modelId, themeName, profileRows: pRows, streamIdleTimeoutSec, contextLengthTokens } = step;
    const id = runtimeId(option.kind);
    const entry: RuntimeConfigDocument["runtimes"][number] = {
      id,
      kind: option.kind,
      baseUrl,
      role: "primary",
      ...(apiKey ? { apiKey } : {}),
      ...(modelId ? { defaultModelId: modelId } : {}),
    };

    // Build profiles section only when user assigned non-default models
    const profiles: RuntimeConfigDocument["profiles"] = {};
    if (pRows && pRows.length > 0) {
      for (const row of pRows) {
        if (row.profile !== "fallback-general") {
          profiles[row.profile] = { runtimeId: id, modelId: row.modelId };
        }
      }
    }

    const doc: RuntimeConfigDocument = {
      profile: "user-setup",
      defaultRuntimeId: id,
      runtimes: [entry],
      ...(Object.keys(profiles).length > 0 ? { profiles } : {}),
      ...(streamIdleTimeoutSec !== undefined ? { streamIdleTimeoutSec } : {}),
      ...(contextLengthTokens !== undefined ? { contextLengthTokens } : {}),
    };
    setTheme(themeName);
    fs.mkdir(CONFIG_DIR, { recursive: true })
      .then(() => fs.writeFile(CONFIG_PATH, JSON.stringify(doc, null, 2) + "\n", "utf8"))
      .then(() => {
        setStep({ id: "done", configPath: CONFIG_PATH, runtimeLabel: option.label, baseUrl, modelId, themeName });
      })
      .catch(() => {
        setStep({ id: "done", configPath: CONFIG_PATH, runtimeLabel: option.label, baseUrl, modelId, themeName });
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id]);

  // Done step: short delay so the user sees the success screen, then hand off to TUI.
  useEffect(() => {
    if (step.id !== "done") return;
    const id = setTimeout(() => { onComplete(); }, 900);
    return () => clearTimeout(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id]);

  if (step.id === "runtime-select") {
    return (
      <StepRuntime
        cursor={runtimeCursor}
        onCursorChange={setRuntimeCursor}
        onSelect={(idx) => {
          const opt = RUNTIME_OPTIONS[idx];
          if (!opt) return;
          setUrlInput(opt.defaultUrl);
          setKeyInput(opt.defaultKey);
          setStep({ id: "url-input", option: opt });
        }}
      />
    );
  }

  if (step.id === "url-input") {
    return (
      <StepText
        step={2}
        total={5}
        label="Base URL"
        subtitle={`${step.option.label} — Connection`}
        value={urlInput}
        onChange={setUrlInput}
        required
        onConfirm={(url) => {
          if (step.option.requiresKey) {
            setStep({ id: "key-input", option: step.option, baseUrl: url });
          } else {
            setThemeCursor(0);
            setStep({ id: "theme-select", option: step.option, baseUrl: url, apiKey: keyInput });
          }
        }}
      />
    );
  }

  if (step.id === "key-input") {
    return (
      <StepText
        step={2}
        total={5}
        label="API Key"
        subtitle={`${step.option.label} — API Key`}
        value={keyInput}
        onChange={setKeyInput}
        required={step.option.requiresKey}
        password
        onConfirm={(key) => {
          setThemeCursor(0);
          setStep({ id: "theme-select", option: step.option, baseUrl: step.baseUrl, apiKey: key });
        }}
      />
    );
  }

  if (step.id === "theme-select") {
    return (
      <StepTheme
        cursor={themeCursor}
        onCursorChange={setThemeCursor}
        onSelect={(name) => {
          setStep({ id: "probing", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey });
        }}
      />
    );
  }

  if (step.id === "probing") {
    const descriptor = {
      id: runtimeId(step.option.kind),
      kind: step.option.kind,
      baseUrl: step.baseUrl,
      role: "primary" as const,
      ...(step.apiKey ? { apiKey: step.apiKey } : {}),
    };
    const chosenTheme = (THEME_NAMES[themeCursor] ?? "midnight") as ThemeName;
    return (
      <StepProbing
        descriptor={descriptor}
        onDone={(models) => {
          if (models.length > 0) {
            setModelCursor(0);
            setStep({ id: "model-select", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, models });
          } else {
            setModelInput("");
            setStep({ id: "model-input", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey });
          }
        }}
        onError={(error) => {
          setStep({ id: "probe-error", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, error });
        }}
      />
    );
  }

  if (step.id === "probe-error") {
    const chosenTheme = (THEME_NAMES[themeCursor] ?? "midnight") as ThemeName;
    return (
      <Box flexDirection="column" paddingX={1}>
        <Header step={4} total={5} subtitle="Connection failed" />
        <Box flexDirection="column" gap={1}>
          <Text color={theme.danger}>✗  {step.error}</Text>
          <Text color={theme.fgMuted}>Make sure the runtime is running, then enter the model ID manually.</Text>
        </Box>
        <Box marginTop={1} />
        <StepText
          step={4}
          total={5}
          label="Model ID"
          subtitle="Enter model ID manually"
          value={modelInput}
          onChange={setModelInput}
          onConfirm={(modelId) => {
            setStep({ id: "ctx-select", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, modelId, themeName: chosenTheme, models: [] });
          }}
        />
      </Box>
    );
  }

  if (step.id === "model-select") {
    const chosenTheme = (THEME_NAMES[themeCursor] ?? "midnight") as ThemeName;
    return (
      <StepModelSelect
        models={step.models}
        cursor={modelCursor}
        onCursorChange={setModelCursor}
        onSelect={(modelId) => {
          setStep({ id: "ctx-select", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, modelId, themeName: chosenTheme, models: step.models });
        }}
      />
    );
  }

  if (step.id === "ctx-select") {
    return (
      <StepCtxSelect
        cursor={ctxCursor}
        onCursorChange={setCtxCursor}
        onConfirm={(tokens) => {
          if (step.models.length >= 2) {
            const initialRows: ProfileRow[] = PROFILE_ROWS_TEMPLATE.map((t) => ({ ...t, modelId: step.modelId }));
            setProfileRows(initialRows);
            setProfileRowCursor(0);
            setStep({ id: "profile-assign", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, models: step.models, primaryModelId: step.modelId, themeName: step.themeName, contextLengthTokens: tokens });
          } else {
            setStep({ id: "timeout-select", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, modelId: step.modelId, themeName: step.themeName, contextLengthTokens: tokens });
          }
        }}
        onSkip={() => {
          if (step.models.length >= 2) {
            const initialRows: ProfileRow[] = PROFILE_ROWS_TEMPLATE.map((t) => ({ ...t, modelId: step.modelId }));
            setProfileRows(initialRows);
            setProfileRowCursor(0);
            setStep({ id: "profile-assign", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, models: step.models, primaryModelId: step.modelId, themeName: step.themeName });
          } else {
            setStep({ id: "timeout-select", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, modelId: step.modelId, themeName: step.themeName });
          }
        }}
      />
    );
  }

  if (step.id === "profile-assign") {
    return (
      <StepProfileAssign
        models={step.models}
        rows={profileRows}
        rowCursor={profileRowCursor}
        onRowCursorChange={setProfileRowCursor}
        onModelCycle={(rowIdx, dir) => {
          setProfileRows((prev) => prev.map((row, i) => {
            if (i !== rowIdx) return row;
            const idx = step.models.findIndex((m) => m.id === row.modelId);
            const next = (idx + dir + step.models.length) % step.models.length;
            return { ...row, modelId: step.models[next]?.id ?? row.modelId };
          }));
        }}
        onConfirm={(rows) => {
          const primaryRow = rows.find((r) => r.profile === "fallback-general");
          const modelId = primaryRow?.modelId ?? step.primaryModelId;
          const base = { id: "timeout-select" as const, option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, modelId, themeName: step.themeName, profileRows: rows };
          setStep(step.contextLengthTokens !== undefined ? { ...base, contextLengthTokens: step.contextLengthTokens } : base);
        }}
        onSkip={() => {
          const base = { id: "timeout-select" as const, option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, modelId: step.primaryModelId, themeName: step.themeName };
          setStep(step.contextLengthTokens !== undefined ? { ...base, contextLengthTokens: step.contextLengthTokens } : base);
        }}
      />
    );
  }

  if (step.id === "timeout-select") {
    return (
      <StepTimeoutSelect
        cursor={timeoutCursor}
        onCursorChange={setTimeoutCursor}
        onConfirm={(sec) => {
          const base = { id: "saving" as const, option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, modelId: step.modelId, themeName: step.themeName, streamIdleTimeoutSec: sec };
          const withCtx = step.contextLengthTokens !== undefined ? { ...base, contextLengthTokens: step.contextLengthTokens } : base;
          setStep(step.profileRows !== undefined ? { ...withCtx, profileRows: step.profileRows } : withCtx);
        }}
        onSkip={() => {
          const base = { id: "saving" as const, option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, modelId: step.modelId, themeName: step.themeName };
          const withCtx = step.contextLengthTokens !== undefined ? { ...base, contextLengthTokens: step.contextLengthTokens } : base;
          setStep(step.profileRows !== undefined ? { ...withCtx, profileRows: step.profileRows } : withCtx);
        }}
      />
    );
  }

  if (step.id === "model-input") {
    const chosenTheme = (THEME_NAMES[themeCursor] ?? "midnight") as ThemeName;
    return (
      <StepText
        step={5}
        total={5}
        label="Model ID"
        subtitle="Enter model ID"
        value={modelInput}
        onChange={setModelInput}
        onConfirm={(modelId) => {
          setStep({ id: "ctx-select", option: step.option, baseUrl: step.baseUrl, apiKey: step.apiKey, modelId, themeName: chosenTheme, models: [] });
        }}
      />
    );
  }

  if (step.id === "saving") {
    return (
      <Box flexDirection="column" paddingX={1}>
        <Header step={5} total={5} subtitle="Saving configuration" />
        <Text color={theme.fgMuted}>Writing {CONFIG_PATH}…</Text>
      </Box>
    );
  }

  if (step.id === "done") {
    return <StepDone {...step} />;
  }

  return <></>;
}

// ─── Entry point ──────────────────────────────────────────────────────────────

export async function runInit(): Promise<void> {
  return new Promise<void>((resolve) => {
    const { unmount, waitUntilExit } = render(
      createElement(InitWizard, { onComplete: () => { unmount(); resolve(); } })
    );

    waitUntilExit().catch(() => {
      resolve();
    });
  });
}
