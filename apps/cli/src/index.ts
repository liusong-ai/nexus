import { createElement } from "react";
import { render } from "ink";
import { spawn } from "node:child_process";
import { createBootstrapRequest, createDoctorReport, createRuntimeKernel, type RuntimeContainer } from "@nexus-v1/bootstrap-runtime";
import { createEvent } from "@nexus-v1/event-protocol";
import { createQueryEngine } from "@nexus-v1/query-engine";
import { applyReviewGroup, revertReviewGroup } from "@nexus-v1/review-model";
import {
  RuntimeRegistry,
  createGatewayMap,
  createMLXAdapter,
  createMockModelGateway,
  createOllamaAdapter,
  createOpenAICompatibleAdapter,
  createRuntimeDescriptors,
  createServiceContainer,
  listRuntimeModels,
  probeRuntimeModel,
  type ProviderAdapter,
  type RuntimeConfigDocument
} from "@nexus-v1/services";
import { createInitialState, createStore } from "@nexus-v1/state-store";
import { V1_RUNTIME_NAME, asTimestampIso } from "@nexus-v1/types";
import fs from "node:fs/promises";
import path from "node:path";
import { ToolRegistry, defineTool } from "@nexus-v1/tool-runtime";
import {
  createPermissionOverrideKey,
  createPermissionResolution,
  type PermissionScope,
  type PermissionOverride,
  type PermissionRequest,
  type PermissionResolution
} from "@nexus-v1/permission-pipeline";
import { App, type QueryMode } from "./App.js";
import { runInit } from "./Init.js";
import { APP_VERSION } from "./version.js";
import { modeToProfile, classifyQueryProfile, type ModelProfile } from "@nexus-v1/model-routing";
import { generateSessionId, loadLastSession, loadSessionById, listSessions, saveSession } from "./sessions.js";
import { loadSkills, renderSkillPrompt } from "./skills.js";
import { isTrusted, trustDir } from "./trust.js";
import { TrustGate } from "./ui/TrustGate.js";
import {
  buildRagIndex,
  loadIndexCache,
  saveIndexCache,
  createEmbedFn,
  embedIndex,
  retrieveChunks,
  formatChunksForPrompt,
  watchWorkspace,
  type RagIndex,
  type EmbedFn,
} from "@nexus-v1/rag-index";

const request = createBootstrapRequest({
  surface: "cli",
  cwd: process.cwd(),
  startedAt: asTimestampIso(new Date().toISOString())
});

const defaultConfig: RuntimeConfigDocument = {
  profile: "local-default",
  defaultRuntimeId: "local-mock-lmstudio",
  runtimes: [
    {
      id: "local-mock-lmstudio",
      kind: "lmstudio",
      baseUrl: "http://localhost:1234/v1",
      role: "primary",
      apiKey: "1234",
      defaultModelId: "mock/local"
    }
  ]
};

function parseLegacyNexusYaml(raw: string): RuntimeConfigDocument | null {
  const lines = raw.split(/\r?\n/);
  let inBackend = false;
  const backend: Record<string, string> = {};

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (!line.startsWith(" ") && !line.startsWith("\t")) {
      inBackend = trimmed.startsWith("backend:");
      continue;
    }

    if (!inBackend) continue;
    const match = trimmed.match(/^([a-zA-Z0-9_]+):\s*(.+)?$/);
    if (!match) continue;
    const key = match[1];
    const value = match[2];
    if (!key || !value) continue;
    backend[key] = value.replace(/^["']|["']$/g, "");
  }

  if (!backend.type || !backend.base_url) return null;

  const kind =
    backend.type === "openai_compat"
      ? "openai-compatible"
      : (backend.type as RuntimeConfigDocument["runtimes"][number]["kind"]);

  const legacyRuntime: RuntimeConfigDocument["runtimes"][number] = {
    id: "legacy-backend",
    kind,
    baseUrl: backend.base_url,
    role: "primary"
  };
  if (backend.api_key) legacyRuntime.apiKey = backend.api_key;
  if (backend.llm_model) legacyRuntime.defaultModelId = backend.llm_model;

  return {
    profile: "legacy-nexus-import",
    defaultRuntimeId: "legacy-backend",
    runtimes: [legacyRuntime]
  };
}

async function loadRuntimeConfig(): Promise<{ source: string; document: RuntimeConfigDocument }> {
  const envPath = process.env.NEXUS_V1_RUNTIME_CONFIG;
  const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
  const candidates = [
    envPath,
    home ? path.join(home, ".config", "nexus-v1", "runtime.json") : null,
    path.resolve(process.cwd(), "V1/config/runtime.json"),
    path.resolve(process.cwd(), "config/runtime.json")
  ].filter((value): value is string => Boolean(value));

  for (const candidate of candidates) {
    try {
      const raw = await fs.readFile(candidate, "utf8");
      return {
        source: candidate,
        document: JSON.parse(raw) as RuntimeConfigDocument
      };
    } catch {
      continue;
    }
  }

  const legacyCandidates = [
    path.resolve(process.cwd(), "config/nexus.yaml"),
    path.resolve(process.cwd(), "../config/nexus.yaml")
  ];

  for (const candidate of legacyCandidates) {
    try {
      const raw = await fs.readFile(candidate, "utf8");
      const parsed = parseLegacyNexusYaml(raw);
      if (parsed) {
        return {
          source: `${candidate}#backend`,
          document: parsed
        };
      }
    } catch {
      continue;
    }
  }

  return {
    source: "in-memory-default",
    document: defaultConfig
  };
}

const registry = new RuntimeRegistry();
const toolRegistry = new ToolRegistry();
const mockLmStudioAdapter: ProviderAdapter = {
  kind: "lmstudio",
  createGateway(runtime) {
    return createMockModelGateway(runtime, {
      text: "Nexus V1 mock gateway is alive."
    });
  }
};

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", ".next", "build", ".turbo",
  "__pycache__", ".cache", ".nyc_output", "coverage", ".venv",
  "venv", ".tox", "target", ".gradle", "vendor",
]);

async function buildWorkspaceMap(
  root: string,
  rel = ".",
  depth = 0,
  budget = { chars: 0 },
  maxChars = 8_000,
  maxDepth = 6,
): Promise<string> {
  if (depth > maxDepth || budget.chars >= maxChars) return "";
  const indent = "  ".repeat(depth);
  const lines: string[] = [];

  let entries: import("node:fs").Dirent[];
  try {
    const resolved = path.resolve(root, rel);
    entries = await fs.readdir(resolved, { withFileTypes: true });
  } catch { return ""; }

  // Dirs first, then files — alphabetical each group.
  const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith(".") && !SKIP_DIRS.has(e.name)).sort((a, b) => a.name.localeCompare(b.name));
  const files = entries.filter((e) => e.isFile() && !e.name.startsWith(".")).sort((a, b) => a.name.localeCompare(b.name));

  for (const d of dirs) {
    if (budget.chars >= maxChars) { lines.push(`${indent}${d.name}/ [...]`); break; }
    const line = `${indent}${d.name}/\n`;
    lines.push(line);
    budget.chars += line.length;
    const children = await buildWorkspaceMap(root, path.join(rel, d.name), depth + 1, budget, maxChars, maxDepth);
    if (children) lines.push(children);
  }

  for (const f of files) {
    if (budget.chars >= maxChars) { lines.push(`${indent}... (truncated)\n`); break; }
    let sizeStr = "";
    try {
      const st = await fs.stat(path.resolve(root, rel, f.name));
      sizeStr = st.size >= 1024 ? ` (${(st.size / 1024).toFixed(1)}k)` : ` (${st.size}b)`;
    } catch { /* skip */ }
    const line = `${indent}${f.name}${sizeStr}\n`;
    lines.push(line);
    budget.chars += line.length;
  }

  return lines.join("");
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split(/\r?\n/).length;
}

function assertWorkspacePath(workspaceRoot: string, targetPath: string): string {
  const root = path.resolve(workspaceRoot);
  const resolved = path.resolve(root, targetPath);
  const relative = path.relative(root, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Path '${targetPath}' resolves outside the active workspace.`);
  }
  return resolved;
}

async function collectWorkspaceFiles(root: string, relativeDir = ".", depth = 0): Promise<string[]> {
  if (depth > 4) return [];

  const resolvedDir = assertWorkspacePath(root, relativeDir);
  const stat = await fs.stat(resolvedDir);
  if (stat.isFile()) {
    return [relativeDir.replace(/^\.\//, "")];
  }
  const entries = await fs.readdir(resolvedDir, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries) {
    if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "dist") {
      continue;
    }

    const entryRelative = path.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectWorkspaceFiles(root, entryRelative, depth + 1)));
      continue;
    }

    if (entry.isFile()) {
      results.push(entryRelative.replace(/^\.\//, ""));
    }
  }

  return results;
}

async function runShellCommand(command: string, cwd: string, signal?: AbortSignal) {
  return await new Promise<{
    code: number | null;
    stdout: string;
    stderr: string;
  }>((resolve, reject) => {
    const child = spawn("zsh", ["-lc", command], {
      cwd,
      signal,
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });

    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });

    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        code,
        stdout,
        stderr
      });
    });
  });
}

toolRegistry.register(
  defineTool({
    name: "workspace.list",
    domain: "workspace",
    description: "List visible entries under a workspace directory.",
    riskProfile: {
      riskLevel: "low",
      readOnly: true,
      writesData: false,
      networkAccess: false,
      processAccess: false,
      reversible: true,
      workspaceBound: true
    },
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const relativePath =
        typeof input === "object" && input && "path" in input && typeof input.path === "string" ? input.path : ".";
      const resolved = assertWorkspacePath(root, relativePath);
      const entries = await fs.readdir(resolved, { withFileTypes: true });
      const visibleEntries = entries
        .filter((entry) => !entry.name.startsWith("."))
        .map((entry) => `${entry.name}${entry.isDirectory() ? "/" : ""}`);
      const listing = visibleEntries.join("  ");
      return {
        status: "success",
        summary: `Listed ${relativePath} (${visibleEntries.length} entries)`,
        output: `${relativePath}/:\n${listing}`,
        data: {
          path: resolved,
          entries: visibleEntries
        }
      };
    }
  })
);

toolRegistry.register(
  defineTool({
    name: "workspace.describe",
    domain: "workspace",
    description: "Describe the current workspace root and top-level entries.",
    riskProfile: {
      riskLevel: "low",
      readOnly: true,
      writesData: false,
      networkAccess: false,
      processAccess: false,
      reversible: true,
      workspaceBound: true
    },
    handler: async (_input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const entries = await fs.readdir(root);
      const visible = entries.filter((e) => !e.startsWith("."));
      return {
        status: "success",
        summary: `Workspace root: ${root}`,
        output: `Workspace: ${root}\nEntries: ${visible.join(", ") || "(empty)"}`,
        data: {
          root,
          entries
        }
      };
    }
  })
);

toolRegistry.register(
  defineTool({
    name: "workspace.write-note",
    domain: "file",
    description: "Write a local note file into the current workspace.",
    riskProfile: {
      riskLevel: "medium",
      readOnly: false,
      writesData: true,
      networkAccess: false,
      processAccess: false,
      reversible: true,
      workspaceBound: true
    },
    producesReview: true,
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const notePath = path.join(root, ".nexus-v1-note.txt");
      const text = typeof input === "object" && input && "text" in input && typeof input.text === "string" ? input.text : "";
      let beforeText = "";
      let isNewFile = true;
      try {
        beforeText = await fs.readFile(notePath, "utf8");
        isNewFile = false;
      } catch {
        beforeText = "";
        isNewFile = true;
      }
      const nextText = text || "Nexus V1 note";
      await fs.writeFile(notePath, text || "Nexus V1 note");
      return {
        status: "success",
        summary: `Wrote note file at ${notePath}.`,
        reviewChanges: [
          {
            id: "note-file",
            kind: "file_change",
            path: notePath,
            isNewFile,
            insertions: countLines(nextText),
            deletions: isNewFile ? 0 : countLines(beforeText),
            diff: `+${nextText}`,
            beforeText,
            afterText: nextText,
            source: "tool"
          }
        ]
      };
    }
  })
);

toolRegistry.register(
  defineTool({
    name: "file.grep",
    domain: "file",
    description: "Search for a text pattern across workspace files.",
    riskProfile: {
      riskLevel: "low",
      readOnly: true,
      writesData: false,
      networkAccess: false,
      processAccess: false,
      reversible: true,
      workspaceBound: true
    },
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const pattern =
        typeof input === "object" && input && "pattern" in input && typeof input.pattern === "string"
          ? input.pattern.trim()
          : "";
      const relativePath =
        typeof input === "object" && input && "path" in input && typeof input.path === "string" ? input.path : ".";

      if (!pattern) {
        return {
          status: "failed",
          summary: "file.grep requires a non-empty pattern."
        };
      }

      const files = await collectWorkspaceFiles(root, relativePath);
      const matches: Array<{ path: string; line: number; text: string }> = [];

      for (const relativeFile of files) {
        const resolved = assertWorkspacePath(root, relativeFile);
        let content = "";
        try {
          content = await fs.readFile(resolved, "utf8");
        } catch {
          continue;
        }
        const lines = content.split(/\r?\n/);
        lines.forEach((line, index) => {
          if (line.includes(pattern)) {
            matches.push({
              path: relativeFile,
              line: index + 1,
              text: line.trim()
            });
          }
        });
      }

      const matchLines = matches.slice(0, 100)
        .map((m) => `  ${m.path}:${m.line}: ${m.text}`)
        .join("\n");
      const hasMore = matches.length > 100;
      return {
        status: "success",
        summary: matches.length > 0
          ? `Found ${matches.length} match(es) for '${pattern}'`
          : `No matches found for '${pattern}'`,
        output: matches.length > 0
          ? `Found ${matches.length} match(es) for '${pattern}':\n${matchLines}${hasMore ? `\n  [... ${matches.length - 100} more matches]` : ""}`
          : `No matches found for '${pattern}'.`,
        data: {
          pattern,
          matches: matches.slice(0, 100)
        }
      };
    }
  })
);

toolRegistry.register(
  defineTool({
    name: "file.read",
    domain: "file",
    description: "Read a file inside the current workspace.",
    riskProfile: {
      riskLevel: "low",
      readOnly: true,
      writesData: false,
      networkAccess: false,
      processAccess: false,
      reversible: true,
      workspaceBound: true
    },
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const relativePath =
        typeof input === "object" && input && "path" in input && typeof input.path === "string" ? input.path : "";
      if (!relativePath) {
        return {
          status: "failed",
          summary: "file.read requires a relative path."
        };
      }
      const resolved = assertWorkspacePath(root, relativePath);
      const content = await fs.readFile(resolved, "utf8");
      return {
        status: "success",
        summary: `Read ${relativePath} (${content.length} chars)`,
        // output carries full content for model; engine truncates at 20k if needed.
        output: `${relativePath} (${content.length} chars):\n${content}`,
        data: {
          path: resolved,
          content
        }
      };
    }
  })
);

toolRegistry.register(
  defineTool({
    name: "file.str_replace",
    domain: "file",
    description: "Replace the first occurrence of text inside a file and emit review changes.",
    riskProfile: {
      riskLevel: "medium",
      readOnly: false,
      writesData: true,
      networkAccess: false,
      processAccess: false,
      reversible: true,
      workspaceBound: true
    },
    producesReview: true,
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const relativePath =
        typeof input === "object" && input && "path" in input && typeof input.path === "string" ? input.path : "";
      const inp = typeof input === "object" && input ? input as Record<string, unknown> : {};
      const find =
        typeof inp.find === "string" ? inp.find :
        typeof inp.old === "string" ? inp.old :
        typeof inp.old_string === "string" ? inp.old_string :
        typeof inp.old_text === "string" ? inp.old_text :
        typeof inp.search === "string" ? inp.search : "";
      const replace =
        typeof inp.replace === "string" ? inp.replace :
        typeof inp.new === "string" ? inp.new :
        typeof inp.new_string === "string" ? inp.new_string :
        typeof inp.new_text === "string" ? inp.new_text :
        typeof inp.replacement === "string" ? inp.replacement : "";

      if (!relativePath) {
        return {
          status: "failed",
          summary: "file.str_replace requires a relative path."
        };
      }

      if (!find) {
        return {
          status: "failed",
          summary: "file.str_replace: find string is empty. Use field name 'find' (or 'old'/'old_string'/'old_text'). For multi-line content use the <<<FIND / FIND>>> heredoc format."
        };
      }

      const resolved = assertWorkspacePath(root, relativePath);
      const beforeText = await fs.readFile(resolved, "utf8");

      let index = beforeText.indexOf(find);
      let afterText: string;

      if (index === -1) {
        // Fuzzy fallback: match line-by-line ignoring leading whitespace differences.
        const textLines = beforeText.split("\n");
        const findLines = find.split("\n");
        let fuzzyStart = -1;
        outer: for (let i = 0; i <= textLines.length - findLines.length; i++) {
          for (let j = 0; j < findLines.length; j++) {
            if ((textLines[i + j] ?? "").trimStart() !== (findLines[j] ?? "").trimStart()) {
              continue outer;
            }
          }
          fuzzyStart = i;
          break;
        }
        if (fuzzyStart === -1) {
          return {
            status: "failed",
            summary: `Could not find the text in ${relativePath}. Make sure the content matches exactly (check whitespace and indentation). Tip: re-read the file first to get the current content.`
          };
        }
        const replLines = replace.split("\n");
        const newLines = [...textLines.slice(0, fuzzyStart), ...replLines, ...textLines.slice(fuzzyStart + findLines.length)];
        afterText = newLines.join("\n");
        index = 0; // for review metadata
      } else {
        if (beforeText.lastIndexOf(find) !== index) {
          return {
            status: "failed",
            summary: `The find string matches multiple locations in ${relativePath}. Add more surrounding context to make it unique.`
          };
        }
        // Slice-based replacement avoids String.replace() interpreting $& $1 etc.
        afterText = beforeText.slice(0, index) + replace + beforeText.slice(index + find.length);
      }
      await fs.writeFile(resolved, afterText, "utf8");

      return {
        status: "success",
        summary: `Replaced text in ${relativePath}.`,
        reviewChanges: [
          {
            id: `file-str-replace:${relativePath}:${index}`,
            kind: "file_change",
            path: resolved,
            isNewFile: false,
            insertions: countLines(replace),
            deletions: countLines(find),
            diff: `-${find}\n+${replace}`,
            beforeText,
            afterText,
            source: "tool"
          }
        ]
      };
    }
  })
);

toolRegistry.register(
  defineTool({
    name: "file.write",
    domain: "file",
    description: "Write a file inside the current workspace and emit review changes.",
    riskProfile: {
      riskLevel: "medium",
      readOnly: false,
      writesData: true,
      networkAccess: false,
      processAccess: false,
      reversible: true,
      workspaceBound: true
    },
    producesReview: true,
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const inp = typeof input === "object" && input ? input as Record<string, unknown> : {};
      const relativePath = typeof inp.path === "string" ? inp.path : "";
      const nextText =
        typeof inp.text === "string" ? inp.text :
        typeof inp.content === "string" ? inp.content :
        typeof inp.body === "string" ? inp.body : "";

      if (!relativePath) {
        return {
          status: "failed",
          summary: "file.write requires a 'path' field."
        };
      }

      if (nextText === "" && !relativePath.endsWith("/")) {
        return {
          status: "failed",
          summary: `file.write: 'text' content is empty for ${relativePath}. Use field "text" (or heredoc <<<NEXUS) to provide file content.`
        };
      }

      const resolved = assertWorkspacePath(root, relativePath);
      let beforeText = "";
      let isNewFile = true;
      try {
        beforeText = await fs.readFile(resolved, "utf8");
        isNewFile = false;
      } catch {
        beforeText = "";
        isNewFile = true;
      }

      await fs.mkdir(path.dirname(resolved), { recursive: true });
      await fs.writeFile(resolved, nextText, "utf8");

      return {
        status: "success",
        summary: `Wrote ${relativePath}.`,
        reviewChanges: [
          {
            id: `file-write:${relativePath}`,
            kind: "file_change",
            path: resolved,
            isNewFile,
            insertions: countLines(nextText),
            deletions: isNewFile ? 0 : countLines(beforeText),
            diff: `+${nextText}`,
            beforeText,
            afterText: nextText,
            source: "tool"
          }
        ]
      };
    }
  })
);

// ── Shell command classifier ────────────────────────────────────────────────
// Three tiers:
//   "safe"    – read-only inspection; execute directly, low risk
//   "build"   – mutations that are workspace-scoped and reversible; require approval
//   "blocked" – destructive, privileged, or code-from-network; always rejected

type CommandTier = "safe" | "build" | "blocked";

const BLOCKED_PATTERNS: RegExp[] = [
  /\bsudo\b/,
  /\bsu\b(\s|$)/,
  /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*|-rf|-fr)\b/i,  // rm -r / rm -rf / rm -fr
  /\brmdir\s+/,
  /\bmkfs\b/,
  /\bdd\b.*\bof=/,
  /\bshutdown\b/,
  /\breboot\b/,
  /\bhalt\b/,
  /\bpoweroff\b/,
  /\bdiskutil\b.*\berase/i,
  /\bformat\b.*\/dev\//i,
  /\|\s*(bash|sh|zsh|fish|csh|tcsh)\b/,         // pipe-to-shell: curl | sh
  /\beval\b/,
  /\bexec\b\s+/,
  />\s*\/etc\//,
  />\s*\/usr\//,
  />\s*\/bin\//,
  />\s*\/System\//,
  />\s*\/private\//,
  /\bchmod\s+(-R\s+)?[0-7]*7[0-7]*\s+\//,       // chmod 777 / on root paths
  /\bchown\s+.*\s+\//,
  /\bpkill\b.*-9/,
  /\bkillall\b/,
];

const SAFE_PREFIXES: ReadonlyArray<string> = [
  "ls", "ll", "la", "dir",
  "cat", "less", "more", "head", "tail",
  "grep", "rg", "ag",
  "find", "locate", "fd",
  "echo", "printf",
  "pwd", "whoami", "id", "hostname", "uname",
  "which", "type", "command -v",
  "env", "printenv",
  "stat", "file", "du", "df", "free",
  "ps", "top -n", "htop -d",
  "wc", "sort", "uniq", "cut", "tr", "awk", "sed",
  "tree", "bat",
  "git status", "git log", "git diff", "git show",
  "git branch", "git remote", "git stash list",
  "git tag", "git describe", "git blame",
  "git ls-files",
  "jq", "yq", "xmllint",
  "curl -s", "curl --silent",         // GET-only curl patterns
  "wget -q", "wget --quiet",
];

function classifyCommand(cmd: string): CommandTier {
  const normalized = cmd.trim().replace(/\s+/g, " ");

  // Blocked tier checked first — always reject regardless of other patterns.
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(normalized)) return "blocked";
  }

  // Safe tier: command starts with a known read-only prefix.
  const lower = normalized.toLowerCase();
  for (const prefix of SAFE_PREFIXES) {
    if (lower === prefix || lower.startsWith(prefix + " ")) return "safe";
  }

  return "build";
}

toolRegistry.register(
  defineTool({
    name: "shell.run",
    domain: "shell",
    description: "Run a shell command inside the current workspace. Read-only commands execute directly. Build/install commands require approval. Destructive commands (rm -rf, sudo, pipe-to-shell, etc.) are always blocked.",
    riskProfile: {
      riskLevel: "high",
      readOnly: false,
      writesData: true,
      networkAccess: true,
      processAccess: true,
      reversible: false,
      workspaceBound: true
    },
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const command =
        typeof input === "object" && input && "command" in input && typeof input.command === "string"
          ? input.command.trim()
          : "";

      if (!command) {
        return { status: "failed", summary: "shell.run requires a shell command." };
      }

      const tier = classifyCommand(command);

      if (tier === "blocked") {
        return {
          status: "failed",
          summary: `Blocked: '${command}' matches a high-risk pattern (rm -rf / sudo / pipe-to-shell / privileged write). This command cannot be executed by the agent. Ask the user to run it manually.`
        };
      }

      const result = await runShellCommand(command, root, context.signal);
      const stdout = result.stdout.trim();
      const stderr = result.stderr.trim();
      const statusText =
        result.code === 0
          ? `Command completed: ${command}`
          : `Command failed (${result.code ?? "unknown"}): ${command}`;
      const fullOutput = [stdout, stderr].filter(Boolean).join("\n");

      return {
        status: result.code === 0 ? "success" : "failed",
        summary: statusText,
        output: fullOutput ? `${statusText}\n${fullOutput}` : statusText,
        data: { command, tier, code: result.code, stdout: result.stdout, stderr: result.stderr },
        sideEffects: [{ kind: "command_execute", targets: [command], reversible: tier === "safe" }]
      };
    }
  })
);

function printHelp(): void {
  console.log(`${V1_RUNTIME_NAME}`);
  console.log("Usage: nexus [command]\n");
  console.log("Commands:");
  console.log("  (none)      Start the terminal UI  (same as tui)");
  console.log("  init        First-time setup: choose runtime and model");
  console.log("  tui         Start the terminal UI");
  console.log("  index       Rebuild RAG index for current workspace");
  console.log("  doctor      Show runtime bootstrap health");
  console.log("  models      List configured model runtimes");
  console.log("  ping        Probe the default model endpoint");
  console.log("  run         Execute one query without entering TUI");
  console.log("");
  console.log("run options:");
  console.log("  --quiet, -q              Only output the final response");
  console.log("  --output text|json, -o   Output format (default: text)");
  console.log("  --mode chat|agent|plan   Override auto-detected mode");
  console.log("  --readonly               Allow read-only tools only");
  console.log("");
  console.log("Examples:");
  console.log("  nexus run \"explain this codebase\"");
  console.log("  nexus run --quiet \"summarize README.md\"");
  console.log("  nexus run --output json \"list files\" | jq .");
  console.log("  echo \"what does this do?\" | nexus run");
}

function resolveDefaultRouting(container: RuntimeContainer) {
  const runtime = container.config.runtimes.find((item) => item.id === container.config.defaultRuntimeId) ?? container.config.runtimes[0];
  if (!runtime) return null;

  return {
    taskId: "task_bootstrap" as import("@nexus-v1/types").TaskId,
    profile: "fallback-general" as const,
    modelId: runtime.defaultModelId ?? "mock/local",
    runtime: runtime.kind,
    reason: "default-runtime-selection",
    decidedAt: asTimestampIso(new Date().toISOString())
  };
}

function createSurfaceUserMessageEvents(
  text: string,
  now: ReturnType<typeof asTimestampIso>,
  sequenceStart: number,
) {
  const traceId = `trace_surface_${Date.now().toString(36)}` as import("@nexus-v1/types").TraceId;
  const sessionId = `session_surface_${Date.now().toString(36)}` as import("@nexus-v1/types").SessionId;
  const messageId = `msg_user_${Date.now().toString(36)}` as import("@nexus-v1/types").MessageId;

  return [
    createEvent(
      "message.started",
      {
        timestamp: now,
        traceId,
        sessionId,
        sequence: sequenceStart,
        source: "surface"
      },
      {
        messageId,
        role: "user"
      }
    ),
    createEvent(
      "message.delta",
      {
        timestamp: now,
        traceId,
        sessionId,
        sequence: sequenceStart + 1,
        source: "surface"
      },
      {
        messageId,
        text
      }
    ),
    createEvent(
      "message.completed",
      {
        timestamp: now,
        traceId,
        sessionId,
        sequence: sequenceStart + 2,
        source: "surface"
      },
      {
        messageId,
        finalTextLength: text.length
      }
    )
  ] as const;
}

function createInteractiveApprovalController() {
  let activeRequest: PermissionRequest | null = null;
  let resolvePending: ((resolution: PermissionResolution) => void) | null = null;
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  const overrides: PermissionOverride[] = [];

  const clearPending = () => {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
      timeoutHandle = null;
    }
    activeRequest = null;
    resolvePending = null;
  };

  return {
    listOverrides(): readonly PermissionOverride[] {
      return overrides;
    },
    async request(request: PermissionRequest, initial: PermissionResolution): Promise<PermissionResolution> {
      activeRequest = request;
      return await new Promise<PermissionResolution>((resolve) => {
        resolvePending = resolve;
        timeoutHandle = setTimeout(() => {
          if (!resolvePending || !activeRequest) return;
          const timedOutRequest = activeRequest;
          const timedOutResolve = resolvePending;
          clearPending();
          timedOutResolve(
            createPermissionResolution("deny", timedOutRequest, {
              resolvedBy: "system",
              reason: `Permission request timed out after ${timedOutRequest.timeoutMs ?? 30_000}ms.`
            }),
          );
        }, request.timeoutMs ?? 30_000);
      }).finally(() => {
        clearPending();
      });
    },
    hasPending(): boolean {
      return Boolean(activeRequest && resolvePending);
    },
    resolve(decision: "allow" | "deny", scope: PermissionScope = "once"): boolean {
      if (!activeRequest || !resolvePending) return false;
      const request = activeRequest;
      const resolve = resolvePending;
      if (scope !== "once") {
        overrides.push({
          key: createPermissionOverrideKey(request, scope),
          decision,
          scope,
          reason:
            decision === "allow"
              ? `User approved ${request.toolName} for scope ${scope}.`
              : `User denied ${request.toolName} for scope ${scope}.`
        });
      }
      resolve(
        createPermissionResolution(decision, request, {
          resolvedBy: "user",
          reason:
            decision === "allow"
              ? "Approved from the interactive TUI surface."
              : "Rejected from the interactive TUI surface.",
          ...(scope !== "once" ? { scope, override: true } : {})
        }),
      );
      clearPending();
      return true;
    }
  };
}

async function main(): Promise<void> {
  registry.register(mockLmStudioAdapter);
  registry.register(createOpenAICompatibleAdapter("lmstudio"));
  registry.register(createOpenAICompatibleAdapter("openai-compatible"));
  registry.register(createOllamaAdapter());
  registry.register(createMLXAdapter());

  // Parse command before loading config so `init` can write config first.
  const knownCommands = new Set(["tui", "doctor", "models", "ping", "run", "index", "init", "help", "--help", "-h"]);
  const argv = process.argv.slice(2);
  const commandIndex = argv.findIndex((value) => knownCommands.has(value));
  const command = commandIndex >= 0 ? argv[commandIndex] : "tui";
  const commandArgs = commandIndex >= 0 ? argv.slice(commandIndex + 1) : argv;

  if (command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  // Run init wizard before loading config so the written file is picked up below.
  if (command === "init") {
    await runInit();
    process.stdout.write("\x1b[2J\x1b[H");
    // Fall through: load fresh config and start TUI.
  }

  const loaded = await loadRuntimeConfig();
  const runtimes = createRuntimeDescriptors(loaded.document);
  const useMockFallback = loaded.source === "in-memory-default";

  const services = createServiceContainer({
    runtimes,
    gateways: useMockFallback
      ? new Map([
          [
            "local-mock-lmstudio",
            createMockModelGateway(
              {
                id: "local-mock-lmstudio",
                kind: "lmstudio",
                baseUrl: "http://localhost:1234/v1",
                role: "primary",
                defaultModelId: "mock/local"
              },
              { text: "Nexus V1 mock gateway is alive." }
            )
          ]
        ])
      : createGatewayMap(runtimes, registry)
  });

  const container = {
    project: null,
    services,
    config: {
      profile: loaded.document.profile ?? "local-default",
      defaultRuntimeId: loaded.document.defaultRuntimeId,
      defaultModelId: runtimes.find((runtime) => runtime.id === loaded.document.defaultRuntimeId)?.defaultModelId,
      runtimeConfigPath: loaded.source,
      runtimes,
      ...(loaded.document.contextLengthTokens !== undefined ? { contextLengthTokens: loaded.document.contextLengthTokens } : {})
    },
    environment: {
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      interactive: Boolean(process.stdout.isTTY)
    }
  } as const;

  const kernel = createRuntimeKernel(container, request);
  const routing = resolveDefaultRouting(kernel.container);

  type RunOptions = {
    quiet: boolean;
    outputFormat: "text" | "json";
    mode: "chat" | "agent" | "plan";
    readonly: boolean;
  };

  async function runQuery(text: string, opts: RunOptions = { quiet: false, outputFormat: "text", mode: "chat", readonly: false }): Promise<void> {
    if (!routing) {
      process.stderr.write("No default routing decision is available.\n");
      process.exit(1);
      return;
    }

    // Auto-classify or use explicit mode flag
    const profile = opts.mode !== "chat"
      ? modeToProfile(opts.mode)
      : classifyQueryProfile(text);

    // Attempt profile-specific routing, fall back to default
    let activeRouting: import("@nexus-v1/model-routing").RoutingDecision | null = routing;
    const profileBinding = (loaded.document.profiles ?? {})[profile];
    if (profileBinding) {
      const rt = kernel.container.config.runtimes.find((r) => r.id === profileBinding.runtimeId);
      if (rt) {
        activeRouting = {
          taskId: `task_run_${Date.now().toString(36)}` as import("@nexus-v1/types").TaskId,
          profile,
          modelId: profileBinding.modelId,
          runtime: rt.kind,
          reason: "profile-binding",
          decidedAt: asTimestampIso(new Date().toISOString()),
        };
      }
    }

    // Quick BM25 RAG (no embedding in non-interactive mode — too slow)
    let ragContext: string | undefined;
    try {
      const runCwd = process.cwd();
      const idx = await loadIndexCache(runCwd) ?? await buildRagIndex(runCwd);
      const chunks = await retrieveChunks(idx, text, 8, undefined);
      const formatted = formatChunksForPrompt(chunks, 10_000);
      if (formatted.trim()) ragContext = formatted;
    } catch { /* non-fatal */ }

    const policyMode = opts.readonly ? "readonly" : "auto";
    const engine = createQueryEngine({
      kernel,
      routing: activeRouting,
      tools: toolRegistry,
      policyMode,
      // In non-interactive mode, escalated permissions are auto-denied
      resolvePermission: (request: PermissionRequest, _initial: PermissionResolution) =>
        createPermissionResolution("deny", request, {
          reason: "Non-interactive mode: permission escalation not supported.",
          resolvedBy: "system",
        }),
      ...(ragContext !== undefined ? { ragContext } : {}),
    });

    let failed = false;

    for await (const event of engine.run({ text, mode: opts.mode, title: text.slice(0, 80) })) {
      if (opts.outputFormat === "json") {
        process.stdout.write(JSON.stringify(event) + "\n");
        continue;
      }

      // Text mode: assistant output → stdout; metadata → stderr (pipe-safe)
      if (event.type === "message.delta") {
        process.stdout.write(event.payload.text);
      } else if (event.type === "message.completed") {
        process.stdout.write("\n");
      } else if (event.type === "task.failed") {
        failed = true;
        process.stderr.write(`[failed] ${event.payload.message}\n`);
      } else if (!opts.quiet) {
        if (event.type === "task.state") {
          process.stderr.write(`[task] ${event.payload.to}${event.payload.summary ? ` · ${event.payload.summary}` : ""}\n`);
        } else if (event.type === "tool.call") {
          process.stderr.write(`[tool] ${event.payload.toolName} · ${event.payload.intent}\n`);
        } else if (event.type === "tool.result") {
          process.stderr.write(`[tool-result] ${event.payload.summary}\n`);
        } else if (event.type === "review.changes") {
          process.stderr.write(`[review] ${event.payload.summary.filesChanged} file(s), +${event.payload.summary.insertions} -${event.payload.summary.deletions}\n`);
        }
      }
    }

    if (failed) process.exit(1);
  }

  async function readStdin(): Promise<string> {
    return new Promise((resolve, reject) => {
      let data = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk: string) => { data += chunk; });
      process.stdin.on("end", () => resolve(data.trim()));
      process.stdin.on("error", reject);
    });
  }

  if (loaded.source === "in-memory-default" && command !== "init") {
    process.stderr.write("No runtime config found. Run `nexus init` to set up your model connection.\n");
    process.stderr.write(`(Looked for: ~/.config/nexus-v1/runtime.json, V1/config/runtime.json, config/runtime.json)\n\n`);
  }

  if (command === "tui" || command === "init") {
    const cwd = process.cwd();

    // ── Workspace trust gate ──────────────────────────────────────────────
    if (!await isTrusted(cwd)) {
      await new Promise<void>((resolve) => {
        const { unmount, clear } = render(
            createElement(TrustGate, {
              cwd,
              onDecision: async (choice) => {
                clear();
                unmount();
                if (choice === "exit") { process.exit(0); }
                if (choice === "permanent") { await trustDir(cwd); }
                resolve();
              }
            }),
            {
              alternateScreen: true,
              exitOnCtrlC: true,
              patchConsole: false,
            }
          );
      });
    }

    // ── nexus.md project context ──────────────────────────────────────────
    let projectContext: string | undefined;
    try {
      const nexusMd = await fs.readFile(path.join(cwd, "nexus.md"), "utf8");
      if (nexusMd.trim()) projectContext = nexusMd.trim();
    } catch { /* file doesn't exist — fine */ }

    // ── Workspace file map ────────────────────────────────────────────────
    // Scanned once at startup; gives the model an instant project overview
    // so it can navigate files without blind grep loops.
    let workspaceMap: string | undefined;
    try {
      const map = await buildWorkspaceMap(cwd);
      if (map.trim()) workspaceMap = map.trim();
    } catch { /* non-fatal */ }

    // ── RAG index ─────────────────────────────────────────────────────────
    // 1. Try loading from disk cache (instant if valid).
    // 2. Otherwise build BM25 index in-memory (fast, ~1-5s).
    // 3. Kick off background embedding via LM Studio /v1/embeddings.
    // 4. Each onSubmit retrieves top-K chunks and passes as ragContext.
    let ragIndex: RagIndex | null = null;
    let embedFn: EmbedFn | undefined;

    // Detect embedding model from runtime config
    const primaryRuntime = loaded.document.runtimes.find(
      (rt) => rt.id === loaded.document.defaultRuntimeId
    ) ?? loaded.document.runtimes[0];
    const embeddingModelId = loaded.document.embeddingModelId
      ?? "text-embedding-nomic-embed-text-v1.5";

    if (primaryRuntime?.baseUrl) {
      embedFn = createEmbedFn({
        baseUrl: primaryRuntime.baseUrl,
        modelId: embeddingModelId,
        apiKey: primaryRuntime.apiKey,
      });
    }

    // Load cache or build BM25 index (synchronous enough at startup)
    try {
      ragIndex = await loadIndexCache(cwd);
      if (!ragIndex) {
        ragIndex = await buildRagIndex(cwd);
      }
    } catch { /* non-fatal — RAG disabled */ }

    // Compute initial RAG status for UI
    type RagStatus = "off" | "bm25" | "embedding" | "ready";
    const allEmbedded = (idx: typeof ragIndex) =>
      idx !== null && idx.vectors !== undefined && idx.vectors.length === idx.chunks.length;
    let ragStatus: RagStatus =
      !ragIndex ? "off"
      : allEmbedded(ragIndex) ? "ready"
      : embedFn ? "embedding"
      : "bm25";
    let ragProgress: { done: number; total: number } | undefined;
    let rerenderApp: () => void = () => { /* populated after render() */ };

    // Embed any chunks that don't yet have vectors (full index or incremental diff)
    if (ragIndex && embedFn && !allEmbedded(ragIndex)) {
      const indexSnapshot = ragIndex;
      const embedSnapshot = embedFn;
      void (async () => {
        try {
          await embedIndex(indexSnapshot, embedSnapshot, embeddingModelId, (done, total) => {
            ragProgress = { done, total };
            rerenderApp();
          });
          await saveIndexCache(indexSnapshot);
          ragStatus = "ready";
          ragProgress = undefined;
          rerenderApp();
        } catch {
          ragStatus = "bm25";
          ragProgress = undefined;
          rerenderApp();
        }
      })();
    }

    // Start file watcher to keep index fresh while TUI is running
    if (ragIndex) {
      const indexRef = ragIndex;
      watchWorkspace(indexRef, embedFn ?? undefined, () => rerenderApp());
    }

    let sessionId = generateSessionId();
    const lastSession = await loadLastSession();

    const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
    const userSkillsDir = home ? path.join(home, ".config", "nexus-v1", "skills") : null;
    const skills = await loadSkills(userSkillsDir ? [userSkillsDir] : []);

    const initialState = createInitialState();

    const store = createStore(initialState);
    const approvalController = createInteractiveApprovalController();

    const onResolvePermission = (decision: "allow" | "deny", scope?: PermissionScope): void => {
      approvalController.resolve(decision, scope);
    };

    const onPreviewReview = (reviewId: string, itemId: string): void => {
      store.dispatch(
        createEvent(
          "review.preview",
          {
            timestamp: asTimestampIso(new Date().toISOString()),
            traceId: `trace_review_${Date.now().toString(36)}` as import("@nexus-v1/types").TraceId,
            sessionId: (store.getState().session.id ?? `session_review_${Date.now().toString(36)}`) as import("@nexus-v1/types").SessionId,
            taskId: (store.getState().task.id ?? `task_review_${Date.now().toString(36)}`) as import("@nexus-v1/types").TaskId,
            sequence: 1,
            source: "surface"
          },
          {
            reviewId: reviewId as import("@nexus-v1/types").ReviewId,
            itemId
          }
        )
      );
    };

    const onApplyReview = async (reviewId: string, itemIds?: string[]): Promise<void> => {
      const active = store.getState().review.active;
      if (!active || active.reviewId !== reviewId) return;
      const result = await applyReviewGroup(active, itemIds && itemIds.length > 0 ? { itemIds } : undefined);
      store.dispatch(
        createEvent(
          "review.applied",
          {
            timestamp: asTimestampIso(new Date().toISOString()),
            traceId: `trace_review_${Date.now().toString(36)}` as import("@nexus-v1/types").TraceId,
            sessionId: (store.getState().session.id ?? `session_review_${Date.now().toString(36)}`) as import("@nexus-v1/types").SessionId,
            taskId: (store.getState().task.id ?? `task_review_${Date.now().toString(36)}`) as import("@nexus-v1/types").TaskId,
            sequence: 1,
            source: "surface"
          },
          {
            reviewId: reviewId as import("@nexus-v1/types").ReviewId,
            ...(result.itemIds.length > 0 ? { itemIds: result.itemIds } : {}),
            changed: result.changed,
            ...(result.skipped.length > 0 ? { skipped: result.skipped } : {}),
            ...(result.affectedPaths.length > 0 ? { affectedPaths: result.affectedPaths } : {})
          }
        )
      );
    };

    const onRevertReview = async (reviewId: string, itemIds?: string[]): Promise<void> => {
      const active = store.getState().review.active;
      if (!active || active.reviewId !== reviewId) return;
      const result = await revertReviewGroup(active, itemIds && itemIds.length > 0 ? { itemIds } : undefined);
      store.dispatch(
        createEvent(
          "review.reverted",
          {
            timestamp: asTimestampIso(new Date().toISOString()),
            traceId: `trace_review_${Date.now().toString(36)}` as import("@nexus-v1/types").TraceId,
            sessionId: (store.getState().session.id ?? `session_review_${Date.now().toString(36)}`) as import("@nexus-v1/types").SessionId,
            taskId: (store.getState().task.id ?? `task_review_${Date.now().toString(36)}`) as import("@nexus-v1/types").TaskId,
            sequence: 1,
            source: "surface"
          },
          {
            reviewId: reviewId as import("@nexus-v1/types").ReviewId,
            ...(result.itemIds.length > 0 ? { itemIds: result.itemIds } : {}),
            changed: result.changed,
            ...(result.skipped.length > 0 ? { skipped: result.skipped } : {}),
            ...(result.affectedPaths.length > 0 ? { affectedPaths: result.affectedPaths } : {})
          }
        )
      );
    };

    const onClear = (): void => {
      store.setState(createInitialState());
    };

    // Per-runtime availability cache: probe result is reused for 30 s before re-probing.
    const availabilityCache = new Map<string, { available: boolean; checkedAt: number }>();
    const AVAILABILITY_TTL_MS = 30_000;

    async function selectBestRouting(): Promise<import("@nexus-v1/model-routing").RoutingDecision | null> {
      const defaultId = kernel.container.config.defaultRuntimeId;
      const runtimes = [...kernel.container.config.runtimes].sort((a, b) =>
        a.id === defaultId ? -1 : b.id === defaultId ? 1 : 0
      );

      for (const rt of runtimes) {
        const gateway = kernel.container.services.gateways.get(rt.id);
        if (!gateway || !rt.defaultModelId) continue;

        const cached = availabilityCache.get(rt.id);
        let available = false;
        if (cached && Date.now() - cached.checkedAt < AVAILABILITY_TTL_MS) {
          available = cached.available;
        } else {
          try {
            const report = await probeRuntimeModel(gateway, rt.defaultModelId);
            available = report.reachable && !report.error;
            availabilityCache.set(rt.id, { available, checkedAt: Date.now() });
          } catch {
            availabilityCache.set(rt.id, { available: false, checkedAt: Date.now() });
          }
        }

        if (available) {
          const isFallback = rt.id !== defaultId;
          return {
            taskId: `task_${Date.now().toString(36)}` as import("@nexus-v1/types").TaskId,
            profile: "fallback-general" as const,
            modelId: rt.defaultModelId,
            runtime: rt.kind,
            reason: isFallback ? "fallback-runtime-selected" : "default-runtime",
            ...(isFallback && defaultId ? { fallbackFrom: defaultId } : {}),
            decidedAt: asTimestampIso(new Date().toISOString())
          };
        }
      }

      // No probe succeeded — fall back to static config routing so the engine can emit its own error.
      return routing;
    }

    async function selectProfileRouting(profile: ModelProfile): Promise<import("@nexus-v1/model-routing").RoutingDecision | null> {
      const binding = (loaded.document.profiles ?? {})[profile];
      if (!binding) return selectBestRouting();
      const rt = kernel.container.config.runtimes.find((r) => r.id === binding.runtimeId);
      if (!rt) return selectBestRouting();
      const gateway = kernel.container.services.gateways.get(rt.id);
      if (!gateway) return selectBestRouting();
      try {
        const probe = await probeRuntimeModel(gateway, binding.modelId);
        if (!probe.reachable || probe.error) return selectBestRouting();
      } catch { return selectBestRouting(); }
      return {
        taskId: `task_${Date.now().toString(36)}` as import("@nexus-v1/types").TaskId,
        profile,
        modelId: binding.modelId,
        runtime: rt.kind,
        reason: "profile-binding",
        decidedAt: asTimestampIso(new Date().toISOString())
      };
    }

    // Child tool registry: same as toolRegistry but without agent.delegate (prevents recursive delegation).
    const childToolRegistry = new ToolRegistry();
    for (const def of toolRegistry.list()) {
      childToolRegistry.register(def);
    }

    toolRegistry.register(
      defineTool({
        name: "agent.delegate",
        domain: "agent",
        description: "Delegate a sub-task to a specialized agent with optional model or profile selection. Returns the sub-agent's final response.",
        riskProfile: {
          riskLevel: "medium",
          readOnly: false,
          writesData: true,
          networkAccess: false,
          processAccess: false,
          reversible: false,
          workspaceBound: true
        },
        handler: async (input, _context) => {
          const taskText =
            typeof input === "object" && input && "task" in input && typeof input.task === "string"
              ? input.task.trim()
              : "";
          const requestedModelId =
            typeof input === "object" && input && "model" in input && typeof input.model === "string"
              ? input.model.trim()
              : undefined;
          const requestedProfile =
            typeof input === "object" && input && "profile" in input && typeof input.profile === "string"
              ? (input.profile as ModelProfile)
              : undefined;

          if (!taskText) {
            return { status: "failed", summary: "agent.delegate requires a non-empty 'task' string." };
          }

          const delegateProfile = requestedProfile ?? classifyQueryProfile(taskText);
          let delegateRouting = await selectProfileRouting(delegateProfile);

          if (requestedModelId && delegateRouting) {
            const matchingRuntime = kernel.container.config.runtimes.find(
              (rt) => rt.defaultModelId === requestedModelId
            );
            if (matchingRuntime && kernel.container.services.gateways.has(matchingRuntime.id)) {
              delegateRouting = {
                ...delegateRouting,
                modelId: requestedModelId,
                runtime: matchingRuntime.kind,
                reason: "explicit-model-delegation"
              };
            }
          }

          if (!delegateRouting) {
            return { status: "failed", summary: "No routing available for sub-agent delegation." };
          }

          const subtaskId = `subtask_${Date.now().toString(36)}`;
          const parentTaskId = store.getState().task.id ?? "task_unknown";
          store.setState({
            ...store.getState(),
            subtasks: [
              ...store.getState().subtasks,
              {
                id: subtaskId,
                parentTaskId,
                title: taskText.slice(0, 80),
                status: "running" as const,
                ...(requestedModelId !== undefined ? { modelId: requestedModelId } : {})
              }
            ]
          });

          const childEngine = createQueryEngine({
            kernel,
            routing: delegateRouting,
            tools: childToolRegistry,
            policyMode: "auto",
            ...(projectContext !== undefined ? { projectContext } : {}),
            ...(workspaceMap !== undefined ? { workspaceMap } : {}),
            // Auto-approve workspace-scoped operations so the sub-agent can read/write files
            // without requiring interactive user input (which it cannot provide).
            resolvePermission: async (request, initial) => {
              if (initial.decision === "ask" && request.workspaceRoot === kernel.request.cwd) {
                return createPermissionResolution("allow", request, {
                  resolvedBy: "system",
                  reason: "Auto-approved: sub-agent operating within parent workspace scope.",
                  scope: "task" as import("@nexus-v1/permission-pipeline").PermissionScope
                });
              }
              return createPermissionResolution("deny", request, {
                resolvedBy: "system",
                reason: "Sub-agent cannot request interactive permissions outside the workspace."
              });
            }
          });

          let finalText = "";
          let childFailed = false;
          for await (const event of childEngine.run({
            text: taskText,
            mode: "agent",
            title: taskText.slice(0, 80)
          })) {
            if (event.type === "message.delta") {
              finalText += event.payload.text;
            } else if (event.type === "task.failed") {
              childFailed = true;
            }
          }

          const resultText = finalText.trim() || "(sub-agent produced no output)";
          const finalStatus = childFailed ? "failed" as const : "completed" as const;
          store.setState({
            ...store.getState(),
            subtasks: store.getState().subtasks.map((st) =>
              st.id === subtaskId
                ? { ...st, status: finalStatus, result: resultText.slice(0, 200) }
                : st
            )
          });

          return {
            status: childFailed ? "failed" : "success",
            summary: resultText.slice(0, 500)
          };
        }
      })
    );

    const dispatchSystemMessage = (text: string): void => {
      const now = asTimestampIso(new Date().toISOString());
      const traceId = `trace_system_${Date.now().toString(36)}` as import("@nexus-v1/types").TraceId;
      const sid = (store.getState().session.id ?? sessionId) as import("@nexus-v1/types").SessionId;
      const msgId = `msg_system_${Date.now().toString(36)}` as import("@nexus-v1/types").MessageId;
      store.dispatch(createEvent("message.started", { timestamp: now, traceId, sessionId: sid, sequence: 1, source: "surface" }, { messageId: msgId, role: "system" }));
      store.dispatch(createEvent("message.delta", { timestamp: now, traceId, sessionId: sid, sequence: 2, source: "surface" }, { messageId: msgId, text }));
      store.dispatch(createEvent("message.completed", { timestamp: now, traceId, sessionId: sid, sequence: 3, source: "surface" }, { messageId: msgId, finalTextLength: text.length }));
    };

    const onListSessions = async (restoreIndex?: number): Promise<void> => {
      const sessions = await listSessions(10);

      // Restore a session by 1-based index
      if (restoreIndex !== undefined) {
        const target = sessions[restoreIndex - 1];
        if (!target) {
          dispatchSystemMessage(`No session #${restoreIndex}. Run /sessions to see the list.`);
          return;
        }
        const loaded = await loadSessionById(target.id);
        if (!loaded) {
          dispatchSystemMessage(`Could not load session "${target.title}".`);
          return;
        }
        // Clear current conversation, then replay saved messages
        store.setState(createInitialState());
        sessionId = loaded.id;
        const restoreMessages = loaded.messages.filter((m) => m.role === "user" || m.role === "assistant");
        for (const msg of restoreMessages) {
          const now = asTimestampIso(new Date().toISOString());
          const traceId = `trace_restore_${Date.now().toString(36)}` as import("@nexus-v1/types").TraceId;
          const sid = sessionId as import("@nexus-v1/types").SessionId;
          const msgId = `msg_restore_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}` as import("@nexus-v1/types").MessageId;
          store.dispatch(createEvent("message.started", { timestamp: now, traceId, sessionId: sid, sequence: 1, source: "surface" }, { messageId: msgId, role: msg.role as "user" | "assistant" }));
          store.dispatch(createEvent("message.delta", { timestamp: now, traceId, sessionId: sid, sequence: 2, source: "surface" }, { messageId: msgId, text: msg.text }));
          store.dispatch(createEvent("message.completed", { timestamp: now, traceId, sessionId: sid, sequence: 3, source: "surface" }, { messageId: msgId, finalTextLength: msg.text.length }));
        }
        dispatchSystemMessage(`Restored session: "${loaded.title}" (${restoreMessages.length} messages)`);
        return;
      }

      // List sessions
      if (sessions.length === 0) {
        dispatchSystemMessage("No saved sessions found.");
        return;
      }

      const lines = [
        "Recent sessions:",
        ...sessions.map((s, i) => {
          const date = s.updatedAt.slice(0, 16).replace("T", " ");
          return `  ${i + 1}. [${date}] ${s.title}`;
        }),
        "",
        "Type /sessions <n> to restore a session.",
      ];
      dispatchSystemMessage(lines.join("\n"));
    };

    let currentGenerator: AsyncGenerator<import("@nexus-v1/event-protocol").QueryEvent> | null = null;

    // Runtime model override: set by /model command, bypasses profile routing for the current session.
    let modelOverride: { runtimeId: string; modelId: string } | null = null;

    // Derive available models from all configured runtimes that have a defaultModelId.
    const availableModels: import("./ui/ModelPicker.js").ModelOption[] = kernel.container.config.runtimes
      .filter((rt) => Boolean(rt.defaultModelId))
      .map((rt) => ({
        runtimeId: rt.id,
        runtimeKind: rt.kind,
        modelId: rt.defaultModelId!,
      }));

    const onInterrupt = (): void => {
      if (currentGenerator) {
        void currentGenerator.return(undefined);
        currentGenerator = null;
      }
    };

    const onModelSwitch = (opt: import("./ui/ModelPicker.js").ModelOption): void => {
      modelOverride = { runtimeId: opt.runtimeId, modelId: opt.modelId };
      availabilityCache.clear();
    };

    const onSubmit = async (text: string, mode: QueryMode, skillPrompt?: string): Promise<void> => {
      let activeRouting: import("@nexus-v1/model-routing").RoutingDecision | null;

      // In chat mode, classify the query text to auto-select the best profile.
      // In plan/agent mode, the user's explicit choice always wins.
      const effectiveProfile = modelOverride
        ? modeToProfile(mode)
        : mode === "chat"
          ? classifyQueryProfile(text)
          : modeToProfile(mode);

      if (modelOverride) {
        // User explicitly picked a model — use it directly, ignoring profile routing.
        const rt = kernel.container.config.runtimes.find((r) => r.id === modelOverride!.runtimeId);
        activeRouting = rt
          ? {
              taskId: `task_${Date.now().toString(36)}` as import("@nexus-v1/types").TaskId,
              profile: effectiveProfile,
              modelId: modelOverride.modelId,
              runtime: rt.kind,
              reason: "user-model-override",
              decidedAt: asTimestampIso(new Date().toISOString()),
            }
          : await selectProfileRouting(effectiveProfile);
      } else {
        activeRouting = await selectProfileRouting(effectiveProfile);
      }

      if (!activeRouting) return;

      // Retrieve relevant code chunks for this query
      let ragContext: string | undefined;
      if (ragIndex) {
        try {
          const chunks = await retrieveChunks(ragIndex, text, 8, embedFn);
          const formatted = formatChunksForPrompt(chunks, 10_000);
          if (formatted.trim()) ragContext = formatted;
        } catch { /* non-fatal — continue without RAG */ }
      }

      const submittedAt = asTimestampIso(new Date().toISOString());
      for (const event of createSurfaceUserMessageEvents(text, submittedAt, 1)) {
        store.dispatch(event);
      }
      const engine = createQueryEngine({
        kernel,
        routing: activeRouting,
        tools: toolRegistry,
        policyMode: mode === "agent" ? "auto" : "interactive",
        permissionOverrides: approvalController.listOverrides(),
        resolvePermission: (request, initial) => {
          // In agent mode: auto-approve workspace-bound, non-critical, non-network ops.
          // High-risk shell commands and network access still require user approval.
          if (
            mode === "agent" &&
            request.workspaceBound &&
            request.riskLevel !== "critical" &&
            !request.networkAccess &&
            !request.processAccess
          ) {
            return createPermissionResolution("allow", request, {
              resolvedBy: "system",
              reason: "Auto-approved: agent mode, workspace-scoped file operation.",
              scope: "task" as PermissionScope
            });
          }
          return approvalController.request(request, initial);
        },
        ...(projectContext !== undefined ? { projectContext } : {}),
        ...(workspaceMap !== undefined ? { workspaceMap } : {}),
        ...(ragContext !== undefined ? { ragContext } : {}),
        ...(kernel.container.config.contextLengthTokens !== undefined ? { contextLengthTokens: kernel.container.config.contextLengthTokens } : {})
      });

      const effectiveText = skillPrompt
        ? `${skillPrompt}\n\n---\n\n${text}`
        : text;

      // Build conversation history from completed messages in the store.
      // Exclude system messages and the current user message (engine appends input.text).
      // Cap at 20 messages (~10 turns) to prevent unbounded context growth.
      const completedMessages = store.getState().messages.filter((m) => m.completed && m.role !== "system");
      const history = completedMessages
        .slice(0, -1)  // drop the current user message we just dispatched
        .filter((m): m is typeof m & { role: "user" | "assistant" } =>
          m.role === "user" || m.role === "assistant"
        )
        .slice(-20)    // keep only the most recent 20 messages
        .map((m) => ({ role: m.role, content: m.text }));

      const gen = engine.run({ text: effectiveText, mode, title: text.slice(0, 80), history });
      currentGenerator = gen;
      for await (const event of gen) {
        store.dispatch(event);
      }
      currentGenerator = null;
      void saveSession(sessionId, store.getState().messages);
    };

    const modelId = routing?.modelId;
    const runtimeLabel = routing?.runtime ?? "local";

    const onReindex = async (): Promise<void> => {
      ragStatus = "embedding";
      ragProgress = { done: 0, total: 0 };
      rerenderApp();
      try {
        const freshIndex = await buildRagIndex(cwd);
        ragIndex = freshIndex;
        ragProgress = { done: 0, total: freshIndex.chunks.length };
        rerenderApp();
        if (embedFn) {
          await embedIndex(freshIndex, embedFn, embeddingModelId, (done, total) => {
            ragProgress = { done, total };
            rerenderApp();
          });
          await saveIndexCache(freshIndex);
          ragStatus = "ready";
        } else {
          ragStatus = "bm25";
        }
      } catch {
        ragStatus = ragIndex ? "bm25" : "off";
      }
      ragProgress = undefined;
      rerenderApp();
    };

    const buildAppProps = () => ({
      store,
      cwd,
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
      availableModels,
      skills,
      runtimeLabel,
      version: APP_VERSION,
      ragStatus,
      ...(ragProgress !== undefined ? { ragProgress } : {}),
      ...(modelId !== undefined ? { modelId } : {}),
      ...(kernel.container.config.contextLengthTokens !== undefined ? { contextLengthTokens: kernel.container.config.contextLengthTokens } : {})
    });

    const ink = render(createElement(App, buildAppProps()), {
      alternateScreen: true,
      exitOnCtrlC: true,
      patchConsole: false,
    });

    const { rerender, clear, unmount } = ink;

    const forceRedraw = () => {
      clear();
      process.stdout.write("\x1b[2J\x1b[H");
      rerender(createElement(App, buildAppProps()));
    };

    process.stdout.on("resize", forceRedraw);

    const cleanupTui = () => {
      process.stdout.off("resize", forceRedraw);
      clear();
      unmount();
    };

    process.once("SIGINT", () => {
      cleanupTui();
      process.exit(0);
    });

    process.once("SIGTERM", () => {
      cleanupTui();
      process.exit(0);
    });

    rerenderApp = () => {
      rerender(createElement(App, buildAppProps()));
    };

    return;
  }

  if (command === "index") {
    const cwd = process.cwd();
    const primaryRuntime = loaded.document.runtimes.find(
      (rt) => rt.id === loaded.document.defaultRuntimeId
    ) ?? loaded.document.runtimes[0];
    const embModelId = loaded.document.embeddingModelId ?? "text-embedding-nomic-embed-text-v1.5";
    let embedFnCli: EmbedFn | undefined;
    if (primaryRuntime?.baseUrl) {
      embedFnCli = createEmbedFn({
        baseUrl: primaryRuntime.baseUrl,
        modelId: embModelId,
        apiKey: primaryRuntime.apiKey,
      });
    }
    console.log(`Building RAG index for: ${cwd}`);
    const idx = await buildRagIndex(cwd);
    console.log(`  Indexed ${idx.chunks.length} chunks.`);
    if (embedFnCli) {
      console.log(`  Embedding with model: ${embModelId}`);
      await embedIndex(idx, embedFnCli, embModelId, (done, total) => {
        process.stdout.write(`\r  Embedding: ${done}/${total}`);
      });
      process.stdout.write("\n");
      await saveIndexCache(idx);
      console.log("  Index saved. RAG status: ready.");
    } else {
      await saveIndexCache(idx);
      console.log("  No embedding runtime configured — BM25 index saved.");
    }
    return;
  }

  if (command === "run") {
    const opts = { quiet: false, outputFormat: "text" as "text" | "json", mode: "chat" as "chat" | "agent" | "plan", readonly: false };
    const textParts: string[] = [];
    let i = 0;
    while (i < commandArgs.length) {
      const arg = commandArgs[i]!;
      if (arg === "--quiet" || arg === "-q") { opts.quiet = true; }
      else if (arg === "--readonly") { opts.readonly = true; }
      else if ((arg === "--output" || arg === "-o") && commandArgs[i + 1]) {
        const val = commandArgs[++i]!;
        if (val === "json" || val === "text") opts.outputFormat = val;
      } else if (arg.startsWith("--output=")) {
        const val = arg.slice(9);
        if (val === "json" || val === "text") opts.outputFormat = val;
      } else if ((arg === "--mode" || arg === "-m") && commandArgs[i + 1]) {
        const val = commandArgs[++i]!;
        if (val === "chat" || val === "agent" || val === "plan") opts.mode = val;
      } else if (arg.startsWith("--mode=")) {
        const val = arg.slice(7);
        if (val === "chat" || val === "agent" || val === "plan") opts.mode = val;
      } else {
        textParts.push(arg);
      }
      i++;
    }

    let text = textParts.join(" ").trim();

    // Read from stdin: explicit "-" arg, or piped input (no TTY) with no text
    if (text === "-" || (!text && !process.stdin.isTTY)) {
      text = await readStdin();
    }

    if (!text) {
      process.stderr.write("Usage: nexus run [options] \"prompt\"\n");
      process.stderr.write("       echo \"prompt\" | nexus run\n");
      process.stderr.write("\nOptions:\n");
      process.stderr.write("  --quiet, -q              Only output the final response\n");
      process.stderr.write("  --output text|json, -o   Output format (default: text)\n");
      process.stderr.write("  --mode chat|agent|plan   Mode (default: auto-detect)\n");
      process.stderr.write("  --readonly               Allow read-only tools only\n");
      process.exit(1);
      return;
    }

    await runQuery(text, opts);
    return;
  }

  if (command === "doctor") {
    const report = createDoctorReport(kernel);
    console.log(`${V1_RUNTIME_NAME} doctor`);
    console.log(`Config: ${loaded.source}`);
    for (const check of report.checks) {
      console.log(`- [${check.status}] ${check.key}: ${check.message}`);
    }
    for (const runtime of kernel.container.config.runtimes) {
      const gateway = kernel.container.services.gateways.get(runtime.id);
      if (!gateway || !runtime.defaultModelId) continue;
      const probe = await probeRuntimeModel(gateway, runtime.defaultModelId);
      if (probe.error) {
        console.log(`- [warn] probe:${runtime.id}: ${probe.error.code} - ${probe.error.message}`);
      } else {
        console.log(`- [ok] probe:${runtime.id}: model '${probe.modelId}' reachable`);
      }
    }
  } else if (command === "models") {
    console.log(`${V1_RUNTIME_NAME} models`);
    console.log(`Config: ${loaded.source}`);
    if (kernel.container.config.runtimes.length === 0) {
      console.log("No model runtimes configured yet.");
    } else {
      for (const runtime of kernel.container.config.runtimes) {
        const gatewayReady = kernel.container.services.gateways.has(runtime.id) ? "gateway-ready" : "no-gateway";
        console.log(`- ${runtime.id} (${runtime.kind}) -> ${runtime.baseUrl} [${gatewayReady}]`);
        try {
          const models = await listRuntimeModels(runtime);
          if (models.length === 0) {
            console.log("    models: none returned");
          } else {
            console.log(`    models: ${models.map((item) => item.id).join(", ")}`);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unable to list models.";
          console.log(`    models: unavailable (${message})`);
        }
      }
    }
  } else if (command === "ping") {
    console.log(`${V1_RUNTIME_NAME} ping`);
    console.log(`Config: ${loaded.source}`);
    console.log(`Bootstrap prepared for ${request.surface} at ${request.cwd}.`);
    console.log(`Ready: ${kernel.ready ? "yes" : "no"}`);
    const runtimeId = kernel.container.config.defaultRuntimeId ?? kernel.container.config.runtimes[0]?.id;
    const runtime = runtimeId ? kernel.container.config.runtimes.find((item) => item.id === runtimeId) : undefined;
    const gateway = runtimeId ? kernel.container.services.gateways.get(runtimeId) : undefined;
    if (gateway && runtime) {
      const modelId = runtime.defaultModelId ?? "mock/local";
      const probe = await probeRuntimeModel(gateway, modelId);
      if (probe.error) {
        console.log(`Probe: ${probe.error.code} - ${probe.error.message}`);
      } else if (probe.capabilities) {
        console.log(
          `Probe: streaming=${probe.capabilities.streaming}, textToolFallback=${probe.capabilities.textToolFallback}, codeEditing=${probe.capabilities.codeEditing}`
        );
      }

      try {
        const response = await gateway.complete({
          requestId: "req_ping" as import("@nexus-v1/types").RequestId,
          runtime: runtime.kind,
          modelId,
          messages: [{ role: "user", content: "ping" }]
        });
        console.log(`Model response: ${response.text}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Model request failed.";
        console.log(`Model response failed: ${message}`);
      }
    } else {
      console.log("No default runtime/gateway available.");
    }
  } else {
    printHelp();
  }
}

await main();
