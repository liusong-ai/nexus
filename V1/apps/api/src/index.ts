import { createBootstrapRequest, createRuntimeKernel, type RuntimeContainer } from "@nexus-v1/bootstrap-runtime";
import type { QueryEvent } from "@nexus-v1/event-protocol";
import { modeToProfile } from "@nexus-v1/model-routing";
import {
  createPermissionOverrideKey,
  createPermissionResolution,
  type PermissionOverride,
  type PermissionRequest,
  type PermissionResolution,
  type PermissionScope
} from "@nexus-v1/permission-pipeline";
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
import { ToolRegistry, defineTool } from "@nexus-v1/tool-runtime";
import { asTimestampIso } from "@nexus-v1/types";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";

const APP_VERSION = "1.4.0";
const PORT = parseInt(process.env.NEXUS_API_PORT ?? "7860", 10);

// ---------------------------------------------------------------------------
// Runtime setup (shared with CLI, extracted to common pattern)
// ---------------------------------------------------------------------------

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
  return { profile: "legacy-nexus-import", defaultRuntimeId: "legacy-backend", runtimes: [legacyRuntime] };
}

async function loadRuntimeConfig(): Promise<{ source: string; document: RuntimeConfigDocument }> {
  const envPath = process.env.NEXUS_V1_RUNTIME_CONFIG;
  const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
  const candidates = [
    envPath,
    home ? path.join(home, ".config", "nexus-v1", "runtime.json") : null,
    path.resolve(process.cwd(), "V1/config/runtime.json"),
    path.resolve(process.cwd(), "config/runtime.json")
  ].filter((v): v is string => Boolean(v));

  for (const candidate of candidates) {
    try {
      const raw = await fs.readFile(candidate, "utf8");
      return { source: candidate, document: JSON.parse(raw) as RuntimeConfigDocument };
    } catch { continue; }
  }

  for (const candidate of [
    path.resolve(process.cwd(), "config/nexus.yaml"),
    path.resolve(process.cwd(), "../config/nexus.yaml")
  ]) {
    try {
      const raw = await fs.readFile(candidate, "utf8");
      const parsed = parseLegacyNexusYaml(raw);
      if (parsed) return { source: `${candidate}#backend`, document: parsed };
    } catch { continue; }
  }

  return { source: "in-memory-default", document: defaultConfig };
}

// ---------------------------------------------------------------------------
// Tool registry (same tools as CLI)
// ---------------------------------------------------------------------------

function countLines(text: string): number {
  return text ? text.split(/\r?\n/).length : 0;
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
  if (stat.isFile()) return [relativeDir.replace(/^\.\//, "")];
  const entries = await fs.readdir(resolvedDir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "dist") continue;
    const entryRelative = path.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectWorkspaceFiles(root, entryRelative, depth + 1)));
    } else if (entry.isFile()) {
      results.push(entryRelative.replace(/^\.\//, ""));
    }
  }
  return results;
}

async function runShellCommand(command: string, cwd: string, signal?: AbortSignal) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn("zsh", ["-lc", command], { cwd, signal, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("error", reject);
    child.on("close", (code) => { resolve({ code, stdout, stderr }); });
  });
}

function buildToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();

  registry.register(defineTool({
    name: "workspace.list",
    domain: "workspace",
    description: "List visible entries under a workspace directory.",
    riskProfile: { riskLevel: "low", readOnly: true, writesData: false, networkAccess: false, processAccess: false, reversible: true, workspaceBound: true },
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const relativePath = typeof input === "object" && input && "path" in input && typeof input.path === "string" ? input.path : ".";
      const resolved = assertWorkspacePath(root, relativePath);
      const entries = await fs.readdir(resolved, { withFileTypes: true });
      const visibleEntries = entries.filter((e) => !e.name.startsWith(".")).map((e) => `${e.name}${e.isDirectory() ? "/" : ""}`);
      return { status: "success", summary: `Listed ${relativePath} (${visibleEntries.length} entries).`, data: { path: resolved, entries: visibleEntries } };
    }
  }));

  registry.register(defineTool({
    name: "workspace.describe",
    domain: "workspace",
    description: "Describe the current workspace root and top-level entries.",
    riskProfile: { riskLevel: "low", readOnly: true, writesData: false, networkAccess: false, processAccess: false, reversible: true, workspaceBound: true },
    handler: async (_input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const entries = await fs.readdir(root);
      return { status: "success", summary: `Workspace ${root} contains ${entries.slice(0, 8).join(", ") || "no visible entries"}.`, data: { root, entries } };
    }
  }));

  registry.register(defineTool({
    name: "file.grep",
    domain: "file",
    description: "Search for a text pattern across workspace files.",
    riskProfile: { riskLevel: "low", readOnly: true, writesData: false, networkAccess: false, processAccess: false, reversible: true, workspaceBound: true },
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const pattern = typeof input === "object" && input && "pattern" in input && typeof input.pattern === "string" ? input.pattern.trim() : "";
      const relativePath = typeof input === "object" && input && "path" in input && typeof input.path === "string" ? input.path : ".";
      if (!pattern) return { status: "failed", summary: "file.grep requires a non-empty pattern." };
      const files = await collectWorkspaceFiles(root, relativePath);
      const matches: Array<{ path: string; line: number; text: string }> = [];
      for (const relativeFile of files) {
        const resolved = assertWorkspacePath(root, relativeFile);
        let content = "";
        try { content = await fs.readFile(resolved, "utf8"); } catch { continue; }
        content.split(/\r?\n/).forEach((line, index) => {
          if (line.includes(pattern)) matches.push({ path: relativeFile, line: index + 1, text: line.trim() });
        });
      }
      return { status: "success", summary: matches.length > 0 ? `Found ${matches.length} match(es) for '${pattern}'.` : `No matches found for '${pattern}'.`, data: { pattern, matches: matches.slice(0, 50) } };
    }
  }));

  registry.register(defineTool({
    name: "file.read",
    domain: "file",
    description: "Read a file inside the current workspace.",
    riskProfile: { riskLevel: "low", readOnly: true, writesData: false, networkAccess: false, processAccess: false, reversible: true, workspaceBound: true },
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const relativePath = typeof input === "object" && input && "path" in input && typeof input.path === "string" ? input.path : "";
      if (!relativePath) return { status: "failed", summary: "file.read requires a relative path." };
      const resolved = assertWorkspacePath(root, relativePath);
      const content = await fs.readFile(resolved, "utf8");
      return { status: "success", summary: `Read ${relativePath} (${content.length} chars).`, data: { path: resolved, content } };
    }
  }));

  registry.register(defineTool({
    name: "file.str_replace",
    domain: "file",
    description: "Replace the first occurrence of text inside a file and emit review changes.",
    riskProfile: { riskLevel: "medium", readOnly: false, writesData: true, networkAccess: false, processAccess: false, reversible: true, workspaceBound: true },
    producesReview: true,
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const relativePath = typeof input === "object" && input && "path" in input && typeof input.path === "string" ? input.path : "";
      const find = typeof input === "object" && input && "find" in input && typeof input.find === "string" ? input.find : "";
      const replace = typeof input === "object" && input && "replace" in input && typeof input.replace === "string" ? input.replace : "";
      if (!relativePath) return { status: "failed", summary: "file.str_replace requires a relative path." };
      if (!find) return { status: "failed", summary: "file.str_replace requires a non-empty find string." };
      const resolved = assertWorkspacePath(root, relativePath);
      const beforeText = await fs.readFile(resolved, "utf8");
      const index = beforeText.indexOf(find);
      if (index === -1) return { status: "failed", summary: `Could not find '${find}' in ${relativePath}.` };
      const afterText = beforeText.replace(find, replace);
      await fs.writeFile(resolved, afterText, "utf8");
      return {
        status: "success",
        summary: `Replaced text in ${relativePath}.`,
        reviewChanges: [{ id: `file-str-replace:${relativePath}:${index}`, kind: "file_change", path: resolved, isNewFile: false, insertions: countLines(replace), deletions: countLines(find), diff: `-${find}\n+${replace}`, beforeText, afterText, source: "tool" }]
      };
    }
  }));

  registry.register(defineTool({
    name: "file.write",
    domain: "file",
    description: "Write a file inside the current workspace and emit review changes.",
    riskProfile: { riskLevel: "medium", readOnly: false, writesData: true, networkAccess: false, processAccess: false, reversible: true, workspaceBound: true },
    producesReview: true,
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const relativePath = typeof input === "object" && input && "path" in input && typeof input.path === "string" ? input.path : "";
      const nextText = typeof input === "object" && input && "text" in input && typeof input.text === "string" ? input.text : "";
      if (!relativePath) return { status: "failed", summary: "file.write requires a relative path." };
      const resolved = assertWorkspacePath(root, relativePath);
      let beforeText = "";
      let isNewFile = true;
      try { beforeText = await fs.readFile(resolved, "utf8"); isNewFile = false; } catch { beforeText = ""; isNewFile = true; }
      await fs.mkdir(path.dirname(resolved), { recursive: true });
      await fs.writeFile(resolved, nextText, "utf8");
      return {
        status: "success",
        summary: `Wrote ${relativePath}.`,
        reviewChanges: [{ id: `file-write:${relativePath}`, kind: "file_change", path: resolved, isNewFile, insertions: countLines(nextText), deletions: isNewFile ? 0 : countLines(beforeText), diff: `+${nextText}`, beforeText, afterText: nextText, source: "tool" }]
      };
    }
  }));

  registry.register(defineTool({
    name: "shell.run",
    domain: "shell",
    description: "Run a shell command inside the current workspace.",
    riskProfile: { riskLevel: "high", readOnly: false, writesData: true, networkAccess: true, processAccess: true, reversible: false, workspaceBound: true },
    handler: async (input, context) => {
      const root = context.workspaceRoot ?? process.cwd();
      const command = typeof input === "object" && input && "command" in input && typeof input.command === "string" ? input.command.trim() : "";
      if (!command) return { status: "failed", summary: "shell.run requires a shell command." };
      const result = await runShellCommand(command, root, context.signal);
      const stdout = result.stdout.trim();
      const stderr = result.stderr.trim();
      const statusText = result.code === 0 ? `Command completed: ${command}` : `Command failed (${result.code ?? "unknown"}): ${command}`;
      const outputSummary = [stdout, stderr].filter(Boolean).join("\n");
      return {
        status: result.code === 0 ? "success" : "failed",
        summary: outputSummary ? `${statusText}\n${outputSummary}` : statusText,
        data: { command, code: result.code, stdout: result.stdout, stderr: result.stderr },
        sideEffects: [{ kind: "command_execute", targets: [command], reversible: false }]
      };
    }
  }));

  return registry;
}

// ---------------------------------------------------------------------------
// Approval controller (HTTP variant — resolves via POST /v1/nexus/approve)
// ---------------------------------------------------------------------------

function createHttpApprovalController() {
  let activeRequest: PermissionRequest | null = null;
  let resolvePending: ((resolution: PermissionResolution) => void) | null = null;
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  const overrides: PermissionOverride[] = [];

  const clearPending = () => {
    if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
    activeRequest = null;
    resolvePending = null;
  };

  return {
    listOverrides(): readonly PermissionOverride[] { return overrides; },
    pendingRequestId(): string | null { return activeRequest?.requestId ?? null; },
    async request(request: PermissionRequest, initial: PermissionResolution): Promise<PermissionResolution> {
      activeRequest = request;
      return new Promise<PermissionResolution>((resolve) => {
        resolvePending = resolve;
        timeoutHandle = setTimeout(() => {
          if (!resolvePending || !activeRequest) return;
          const req = activeRequest;
          const res = resolvePending;
          clearPending();
          res(createPermissionResolution("deny", req, { resolvedBy: "system", reason: `Timed out after ${req.timeoutMs ?? 30_000}ms.` }));
        }, request.timeoutMs ?? 30_000);
      }).finally(() => { clearPending(); });
    },
    resolve(requestId: string, decision: "allow" | "deny", scope: PermissionScope = "once"): boolean {
      if (!activeRequest || activeRequest.requestId !== requestId || !resolvePending) return false;
      const request = activeRequest;
      const resolve = resolvePending;
      if (scope !== "once") {
        overrides.push({
          key: createPermissionOverrideKey(request, scope),
          decision,
          scope,
          reason: decision === "allow" ? `Approved ${request.toolName} for scope ${scope}.` : `Denied ${request.toolName} for scope ${scope}.`
        });
      }
      resolve(createPermissionResolution(decision, request, { resolvedBy: "user", reason: decision === "allow" ? "Approved via HTTP API." : "Denied via HTTP API." }));
      clearPending();
      return true;
    }
  };
}

// ---------------------------------------------------------------------------
// CORS helper
// ---------------------------------------------------------------------------

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Session-Id"
};

function corsResponse(body: string | ReadableStream | null, init: ResponseInit = {}): Response {
  return new Response(body, { ...init, headers: { ...CORS_HEADERS, ...(init.headers ?? {}) } });
}

function jsonResponse(data: unknown, status = 200): Response {
  return corsResponse(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

// ---------------------------------------------------------------------------
// SSE helpers
// ---------------------------------------------------------------------------

function sseEvent(data: unknown): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

// ---------------------------------------------------------------------------
// Active task state (one task at a time per server instance)
// ---------------------------------------------------------------------------

type ActiveTask = {
  generator: AsyncGenerator<QueryEvent> | null;
  approvalController: ReturnType<typeof createHttpApprovalController>;
  reviewGroup: import("@nexus-v1/review-model").ReviewGroup | null;
};

let activeTask: ActiveTask | null = null;

// ---------------------------------------------------------------------------
// Extract text from OpenAI-style messages array
// ---------------------------------------------------------------------------

type OAIMessage = { role: string; content: string | Array<{ type: string; text?: string }> };

function extractLastUserText(messages: OAIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.role !== "user") continue;
    if (typeof msg.content === "string") return msg.content;
    if (Array.isArray(msg.content)) {
      return msg.content
        .filter((part) => part.type === "text" && part.text)
        .map((part) => part.text ?? "")
        .join("\n");
    }
  }
  return "";
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const registry = new RuntimeRegistry();
  const mockAdapter: ProviderAdapter = {
    kind: "lmstudio",
    createGateway(runtime) { return createMockModelGateway(runtime, { text: "Nexus V1 API bridge is alive." }); }
  };
  registry.register(mockAdapter);
  registry.register(createOpenAICompatibleAdapter("lmstudio"));
  registry.register(createOpenAICompatibleAdapter("openai-compatible"));
  registry.register(createOllamaAdapter());
  registry.register(createMLXAdapter());

  const loaded = await loadRuntimeConfig();
  const runtimes = createRuntimeDescriptors(loaded.document);
  const useMock = loaded.source === "in-memory-default";

  const services = createServiceContainer({
    runtimes,
    gateways: useMock
      ? new Map([["local-mock-lmstudio", createMockModelGateway({ id: "local-mock-lmstudio", kind: "lmstudio", baseUrl: "http://localhost:1234/v1", role: "primary", defaultModelId: "mock/local" }, { text: "Nexus V1 API bridge is alive." })]])
      : createGatewayMap(runtimes, registry)
  });

  const container: RuntimeContainer = {
    project: null,
    services,
    config: {
      profile: loaded.document.profile ?? "local-default",
      defaultRuntimeId: loaded.document.defaultRuntimeId,
      defaultModelId: runtimes.find((rt) => rt.id === loaded.document.defaultRuntimeId)?.defaultModelId,
      runtimeConfigPath: loaded.source,
      runtimes
    },
    environment: { platform: process.platform, arch: process.arch, nodeVersion: process.version, interactive: false }
  };

  const toolRegistry = buildToolRegistry();

  function makeKernel(workspaceRoot: string) {
    return createRuntimeKernel(container, createBootstrapRequest({
      surface: "ide-bridge",
      cwd: workspaceRoot,
      startedAt: asTimestampIso(new Date().toISOString())
    }));
  }

  function resolveRouting(mode: "chat" | "agent" | "plan" = "chat", modelHint?: string) {
    const profile = modeToProfile(mode);
    const profileBinding = (loaded.document.profiles ?? {})[profile];

    let rt = modelHint
      ? runtimes.find((r) => r.defaultModelId === modelHint)
      : profileBinding
        ? runtimes.find((r) => r.id === profileBinding.runtimeId)
        : runtimes.find((r) => r.id === container.config.defaultRuntimeId);
    rt ??= runtimes[0];
    if (!rt) return null;

    const modelId = modelHint ?? profileBinding?.modelId ?? rt.defaultModelId ?? "mock/local";
    const reason = modelHint ? "explicit-model" : profileBinding ? "profile-binding" : "api-default-routing";

    return {
      taskId: `task_api_${Date.now().toString(36)}` as import("@nexus-v1/types").TaskId,
      profile,
      modelId,
      runtime: rt.kind,
      reason,
      decidedAt: asTimestampIso(new Date().toISOString())
    };
  }

  const server = Bun.serve({
    port: PORT,
    async fetch(req) {
      const url = new URL(req.url);

      if (req.method === "OPTIONS") {
        return corsResponse(null, { status: 204 });
      }

      // ------------------------------------------------------------------
      // GET /v1/health
      // ------------------------------------------------------------------
      if (req.method === "GET" && url.pathname === "/v1/health") {
        return jsonResponse({
          status: "ok",
          version: APP_VERSION,
          runtimeConfig: loaded.source,
          runtimes: runtimes.map((rt) => ({ id: rt.id, kind: rt.kind, model: rt.defaultModelId }))
        });
      }

      // ------------------------------------------------------------------
      // GET /v1/models
      // ------------------------------------------------------------------
      if (req.method === "GET" && url.pathname === "/v1/models") {
        const modelList: Array<{ id: string; runtime: string }> = [];
        for (const rt of runtimes) {
          try {
            const models = await listRuntimeModels(rt);
            for (const m of models) modelList.push({ id: m.id, runtime: rt.kind });
          } catch {
            if (rt.defaultModelId) modelList.push({ id: rt.defaultModelId, runtime: rt.kind });
          }
        }
        return jsonResponse({ models: modelList });
      }

      // ------------------------------------------------------------------
      // GET /v1/projects/health (legacy compat)
      // ------------------------------------------------------------------
      if (req.method === "GET" && url.pathname === "/v1/projects/health") {
        const project = url.searchParams.get("project") ?? process.cwd();
        let exists = false;
        try { await fs.access(project); exists = true; } catch { /* noop */ }
        return jsonResponse({ status: exists ? "ok" : "not_found", workspace_root: project, project });
      }

      // ------------------------------------------------------------------
      // POST /v1/nexus/chat | /v1/nexus/agent | /v1/nexus/plan
      // ------------------------------------------------------------------
      if (req.method === "POST" && /^\/v1\/nexus\/(chat|agent|plan)$/.test(url.pathname)) {
        const modeMatch = url.pathname.match(/\/(chat|agent|plan)$/);
        const mode = (modeMatch?.[1] ?? "chat") as "chat" | "agent" | "plan";

        let body: Record<string, unknown>;
        try { body = await req.json() as Record<string, unknown>; } catch {
          return errorResponse("Invalid JSON body.");
        }

        const messages = Array.isArray(body.messages) ? (body.messages as OAIMessage[]) : [];
        const text = extractLastUserText(messages);
        if (!text) return errorResponse("No user message found in messages array.");

        const workspaceRoot = typeof body.workspace_root === "string" && body.workspace_root
          ? body.workspace_root
          : process.cwd();
        const modelHint = typeof body.model === "string" && body.model ? body.model : undefined;
        const requireApproval = body.require_approval !== false;

        const routing = resolveRouting(mode, modelHint);
        if (!routing) return errorResponse("No model runtime configured.", 503);

        const kernel = makeKernel(workspaceRoot);
        const approvalController = createHttpApprovalController();

        activeTask = { generator: null, approvalController, reviewGroup: null };

        const engine = createQueryEngine({
          kernel,
          routing,
          tools: toolRegistry,
          policyMode: requireApproval ? "interactive" : "auto",
          permissionOverrides: approvalController.listOverrides(),
          resolvePermission: (request, initial) => approvalController.request(request, initial)
        });

        const gen = engine.run({ text, mode, title: text.slice(0, 80) });
        activeTask.generator = gen;

        const stream = new ReadableStream({
          async start(controller) {
            const enc = new TextEncoder();
            try {
              for await (const event of gen) {
                if (mode === "chat") {
                  // Emit OpenAI-compatible SSE for message deltas
                  if (event.type === "message.delta") {
                    const chunk = { choices: [{ delta: { content: event.payload.text } }] };
                    controller.enqueue(enc.encode(sseEvent(chunk)));
                  } else if (event.type === "task.completed" || event.type === "task.failed" || event.type === "task.cancelled") {
                    controller.enqueue(enc.encode("data: [DONE]\n\n"));
                  }
                } else {
                  // Emit V1 QueryEvents directly for agent/plan
                  controller.enqueue(enc.encode(sseEvent(event)));

                  // Track review group for apply/revert
                  if (event.type === "review.changes" && activeTask) {
                    activeTask.reviewGroup = event.payload;
                  }
                }
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : "Stream error";
              if (mode !== "chat") {
                controller.enqueue(enc.encode(sseEvent({ type: "system.error", payload: { message: msg } })));
              }
            } finally {
              if (activeTask?.generator === gen) activeTask.generator = null;
              controller.close();
            }
          }
        });

        return corsResponse(stream, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            "Connection": "keep-alive"
          }
        });
      }

      // ------------------------------------------------------------------
      // POST /v1/nexus/cancel
      // ------------------------------------------------------------------
      if (req.method === "POST" && url.pathname === "/v1/nexus/cancel") {
        if (activeTask?.generator) {
          void activeTask.generator.return(undefined);
          activeTask.generator = null;
        }
        return jsonResponse({ status: "cancelled" });
      }

      // ------------------------------------------------------------------
      // POST /v1/nexus/approve
      // ------------------------------------------------------------------
      if (req.method === "POST" && url.pathname === "/v1/nexus/approve") {
        let body: Record<string, unknown>;
        try { body = await req.json() as Record<string, unknown>; } catch {
          return errorResponse("Invalid JSON body.");
        }
        const requestId = typeof body.request_id === "string" ? body.request_id : "";
        const approved = Boolean(body.approved);
        if (!requestId) return errorResponse("Missing request_id.");
        if (!activeTask) return errorResponse("No active task.", 404);
        const resolved = activeTask.approvalController.resolve(requestId, approved ? "allow" : "deny");
        return jsonResponse({ status: resolved ? "ok" : "not_found" });
      }

      // ------------------------------------------------------------------
      // POST /v1/nexus/review/apply | /v1/nexus/review/revert
      // ------------------------------------------------------------------
      if (req.method === "POST" && url.pathname === "/v1/nexus/review/apply") {
        if (!activeTask?.reviewGroup) return errorResponse("No active review.", 404);
        const result = await applyReviewGroup(activeTask.reviewGroup);
        return jsonResponse({ status: "ok", changed: result.changed, affectedPaths: result.affectedPaths });
      }

      if (req.method === "POST" && url.pathname === "/v1/nexus/review/revert") {
        if (!activeTask?.reviewGroup) return errorResponse("No active review.", 404);
        const result = await revertReviewGroup(activeTask.reviewGroup);
        return jsonResponse({ status: "ok", changed: result.changed, affectedPaths: result.affectedPaths });
      }

      // ------------------------------------------------------------------
      // GET /v1/nexus/probe (model reachability check)
      // ------------------------------------------------------------------
      if (req.method === "GET" && url.pathname === "/v1/nexus/probe") {
        const results: Array<{ id: string; reachable: boolean; model?: string; error?: string }> = [];
        for (const rt of runtimes) {
          const gateway = services.gateways.get(rt.id);
          if (!gateway || !rt.defaultModelId) continue;
          try {
            const probe = await probeRuntimeModel(gateway, rt.defaultModelId);
            results.push({ id: rt.id, reachable: probe.reachable && !probe.error, model: probe.modelId, ...(probe.error ? { error: probe.error.message } : {}) });
          } catch (err) {
            results.push({ id: rt.id, reachable: false, error: err instanceof Error ? err.message : "Unknown error" });
          }
        }
        return jsonResponse({ runtimes: results });
      }

      return errorResponse("Not found.", 404);
    },
    error(err: unknown) {
      console.error("[nexus-api] unhandled error:", err);
      return errorResponse("Internal server error.", 500);
    }
  });

  const source = loaded.source === "in-memory-default" ? " (mock — run nexus init first)" : ` (${loaded.source})`;
  console.log(`Nexus V1 API bridge v${APP_VERSION} listening on http://localhost:${server.port}${source}`);
}

await main();
