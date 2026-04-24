import fs from "node:fs/promises";
import readline from "node:readline/promises";
import path from "node:path";
import {
  createMLXAdapter,
  createOllamaAdapter,
  createOpenAICompatibleAdapter,
  listRuntimeModels,
  RuntimeRegistry,
  type RuntimeConfigDocument,
} from "@nexus-v1/services";

// ─── Constants ───────────────────────────────────────────────────────────────

const HOME = process.env.HOME ?? process.env.USERPROFILE ?? "~";
const CONFIG_DIR = path.join(HOME, ".config", "nexus-v1");
const CONFIG_PATH = path.join(CONFIG_DIR, "runtime.json");

// ─── Runtime Catalogue ───────────────────────────────────────────────────────

type RuntimeOption = {
  label: string;
  kind: "lmstudio" | "openai-compatible" | "ollama" | "mlx";
  defaultUrl: string;
  defaultKey: string;
  promptKey: boolean;
  hint: string;
};

const RUNTIME_OPTIONS: RuntimeOption[] = [
  {
    label: "LM Studio",
    kind: "lmstudio",
    defaultUrl: "http://localhost:1234/v1",
    defaultKey: "lm-studio",
    promptKey: false,
    hint: "Local  ·  Start LM Studio and load a model before continuing.",
  },
  {
    label: "Ollama",
    kind: "ollama",
    defaultUrl: "http://localhost:11434",
    defaultKey: "",
    promptKey: false,
    hint: "Local  ·  Run `ollama serve` and pull a model before continuing.",
  },
  {
    label: "OpenAI",
    kind: "openai-compatible",
    defaultUrl: "https://api.openai.com/v1",
    defaultKey: "",
    promptKey: true,
    hint: "Cloud  ·  Requires an OpenAI API key (sk-...).",
  },
  {
    label: "OpenAI-compatible (custom endpoint)",
    kind: "openai-compatible",
    defaultUrl: "",
    defaultKey: "",
    promptKey: false,
    hint: "Any server implementing the OpenAI chat completions API.",
  },
  {
    label: "MLX  (Apple Silicon)",
    kind: "mlx",
    defaultUrl: "http://localhost:8080/v1",
    defaultKey: "",
    promptKey: false,
    hint: "Local  ·  Run `mlx_lm.server --model <id>` before continuing.",
  },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function line(text = "") {
  console.log(`  ${text}`);
}

function parseChoice(raw: string, max: number): number | null {
  const n = parseInt(raw.trim(), 10);
  if (isNaN(n) || n < 1 || n > max) return null;
  return n - 1;
}

function runtimeId(kind: string): string {
  // Produce a stable, human-readable runtime ID.
  if (kind === "ollama") return "ollama";
  if (kind === "mlx") return "mlx";
  if (kind === "openai-compatible") return "openai-compatible";
  return kind;
}

// ─── Main ────────────────────────────────────────────────────────────────────

export async function runInit(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  const ask = async (prompt: string, def?: string): Promise<string> => {
    const suffix = def !== undefined ? ` [${def}]` : "";
    const raw = await rl.question(`  ${prompt}${suffix}: `);
    const answer = raw.trim();
    return answer.length > 0 ? answer : (def ?? "");
  };

  try {
    console.log();
    line("Nexus V1 — First-time Setup");
    line("─".repeat(44));
    line(`Config will be written to: ${CONFIG_PATH}`);
    console.log();

    // ── Step 1: Runtime ──────────────────────────────────────────────────────

    line("Step 1 of 3  ·  Choose a runtime\n");
    RUNTIME_OPTIONS.forEach((opt, i) => {
      line(`  ${i + 1})  ${opt.label}`);
      line(`       ${opt.hint}`);
    });
    console.log();

    let optionIdx: number | null = null;
    while (optionIdx === null) {
      const raw = await ask("Select runtime", "1");
      optionIdx = parseChoice(raw, RUNTIME_OPTIONS.length);
      if (optionIdx === null) line(`! Please enter a number between 1 and ${RUNTIME_OPTIONS.length}.`);
    }
    const option = RUNTIME_OPTIONS[optionIdx]!;
    console.log();
    line(`→  ${option.label}`);
    console.log();

    // ── Step 2: Connection ───────────────────────────────────────────────────

    line("Step 2 of 3  ·  Configure connection\n");
    const baseUrl = await ask("Base URL", option.defaultUrl);

    let apiKey = "";
    if (option.promptKey) {
      while (!apiKey) {
        apiKey = await ask("API Key");
        if (!apiKey) line("! API key is required for this runtime.");
      }
    } else if (option.defaultKey) {
      apiKey = await ask("API Key", option.defaultKey);
    }

    // ── Step 3: Model ────────────────────────────────────────────────────────

    console.log();
    line("Step 3 of 3  ·  Select default model\n");
    line("Probing runtime…");

    const tempDescriptor = {
      id: runtimeId(option.kind),
      kind: option.kind,
      baseUrl,
      role: "primary" as const,
      ...(apiKey ? { apiKey } : {}),
    };

    // Register adapters so listRuntimeModels can use them.
    const registry = new RuntimeRegistry();
    registry.register(createOpenAICompatibleAdapter("lmstudio"));
    registry.register(createOpenAICompatibleAdapter("openai-compatible"));
    registry.register(createOllamaAdapter());
    registry.register(createMLXAdapter());

    let defaultModelId = "";

    try {
      const models = await listRuntimeModels(tempDescriptor);

      if (models.length > 0) {
        line(`✓  Connected  —  ${models.length} model(s) found:\n`);
        const display = models.slice(0, 20);
        display.forEach((m, i) => {
          line(`  ${String(i + 1).padStart(2)})  ${m.id}`);
        });
        if (models.length > 20) line(`       … and ${models.length - 20} more`);
        console.log();

        let modelIdx: number | null = null;
        let typedId = "";

        const raw = await ask("Select model (number) or type a model ID", "1");
        modelIdx = parseChoice(raw, models.length);
        if (modelIdx !== null) {
          defaultModelId = models[modelIdx]!.id;
        } else {
          typedId = raw.trim();
          defaultModelId = typedId;
        }
      } else {
        line("✓  Connected  —  runtime returned no model list.");
        defaultModelId = await ask("Enter model ID");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      line(`!  Could not reach runtime: ${msg}`);
      line("   Make sure the runtime is running, then re-run `nexus init`.");
      console.log();
      defaultModelId = await ask("Enter model ID manually, or press Enter to skip", "");
    }

    // ── Write Config ─────────────────────────────────────────────────────────

    const id = runtimeId(option.kind);

    const runtimeEntry: RuntimeConfigDocument["runtimes"][number] = {
      id,
      kind: option.kind,
      baseUrl,
      role: "primary",
      ...(apiKey ? { apiKey } : {}),
      ...(defaultModelId ? { defaultModelId } : {}),
    };

    const document: RuntimeConfigDocument = {
      profile: "user-setup",
      defaultRuntimeId: id,
      runtimes: [runtimeEntry],
    };

    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(CONFIG_PATH, JSON.stringify(document, null, 2) + "\n", "utf8");

    // ── Done ─────────────────────────────────────────────────────────────────

    console.log();
    line("─".repeat(44));
    line(`✓  Config saved     ${CONFIG_PATH}`);
    if (defaultModelId) line(`✓  Default model    ${defaultModelId}`);
    line(`✓  Runtime          ${option.label}  (${baseUrl})`);
    console.log();
    line("Run `nexus` to start the TUI.");
    line("Run `nexus init` again to change settings.");
    console.log();
  } finally {
    rl.close();
  }
}
