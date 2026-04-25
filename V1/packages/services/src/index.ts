import type { CapabilitySet, ModelRuntime } from "@nexus-v1/model-routing";
import type { RequestId, TimestampIso } from "@nexus-v1/types";

export type ModelGatewayRole = "primary" | "fallback" | "embedding" | "probe";

export type ModelRuntimeKind = ModelRuntime;

export type ModelChunk =
  | {
      type: "text-delta";
      requestId: RequestId;
      text: string;
      receivedAt: TimestampIso;
    }
  | {
      type: "tool-call-delta";
      requestId: RequestId;
      toolName: string;
      raw: string;
      receivedAt: TimestampIso;
    }
  | {
      type: "done";
      requestId: RequestId;
      receivedAt: TimestampIso;
    };

export type ModelMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
};

export type ModelRequest = {
  requestId: RequestId;
  runtime: ModelRuntimeKind;
  modelId: string;
  messages: readonly ModelMessage[];
  temperature?: number;
  maxOutputTokens?: number;
  metadata?: Record<string, string>;
};

export type ModelResponse = {
  requestId: RequestId;
  runtime: ModelRuntimeKind;
  modelId: string;
  text: string;
  completedAt: TimestampIso;
};

export type ModelCapabilitySet = CapabilitySet & {
  structuredOutput?: boolean;
  imageInput?: boolean;
  multiToolRoundtrip?: boolean;
};

export type RuntimeDescriptor = {
  id: string;
  kind: ModelRuntimeKind;
  baseUrl: string;
  role: ModelGatewayRole;
  apiKey?: string;
  apiKeyEnv?: string;
  defaultModelId?: string;
  streamIdleTimeoutMs?: number;
  contextLengthTokens?: number;
};

export type RuntimeConfigItem = {
  id: string;
  kind: ModelRuntimeKind;
  baseUrl: string;
  role?: ModelGatewayRole;
  apiKey?: string;
  apiKeyEnv?: string;
  defaultModelId?: string;
  enabled?: boolean;
};

export type ProfileBinding = {
  runtimeId: string;
  modelId: string;
};

export type RuntimeConfigDocument = {
  profile?: string;
  defaultRuntimeId?: string;
  runtimes: readonly RuntimeConfigItem[];
  profiles?: Partial<Record<import("@nexus-v1/model-routing").ModelProfile, ProfileBinding>>;
  streamIdleTimeoutSec?: number;
  contextLengthTokens?: number;
  /** Embedding model ID loaded in the primary runtime (for RAG). */
  embeddingModelId?: string;
};

export type ListedModel = {
  id: string;
};

export type ServiceErrorCode =
  | "network-unreachable"
  | "http-error"
  | "invalid-response"
  | "model-not-found"
  | "runtime-misconfigured"
  | "unknown";

export type ServiceError = {
  code: ServiceErrorCode;
  message: string;
  cause?: unknown;
};

export type RuntimeProbeReport = {
  runtimeId: string;
  modelId: string;
  reachable: boolean;
  listedModels: readonly ListedModel[];
  capabilities?: ModelCapabilitySet;
  error?: ServiceError;
};

export interface ModelGateway {
  readonly runtime: RuntimeDescriptor;
  stream(request: ModelRequest): AsyncGenerator<ModelChunk>;
  complete(request: ModelRequest): Promise<ModelResponse>;
  probe(modelId: string): Promise<ModelCapabilitySet>;
}

export interface ProviderAdapter {
  readonly kind: ModelRuntimeKind;
  createGateway(runtime: RuntimeDescriptor): ModelGateway;
}

export class RuntimeRegistry {
  private readonly adapters = new Map<ModelRuntimeKind, ProviderAdapter>();

  register(adapter: ProviderAdapter): void {
    this.adapters.set(adapter.kind, adapter);
  }

  get(kind: ModelRuntimeKind): ProviderAdapter | undefined {
    return this.adapters.get(kind);
  }

  has(kind: ModelRuntimeKind): boolean {
    return this.adapters.has(kind);
  }

  list(): readonly ModelRuntimeKind[] {
    return [...this.adapters.keys()];
  }
}

export type ServiceContainer = {
  readonly ready: boolean;
  readonly runtimes: readonly RuntimeDescriptor[];
  readonly gateways: ReadonlyMap<string, ModelGateway>;
};

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function authHeaders(runtime: RuntimeDescriptor): Record<string, string> {
  if (runtime.apiKey) {
    return {
      Authorization: `Bearer ${runtime.apiKey}`
    };
  }
  if (!runtime.apiKeyEnv) return {};
  const token = process.env[runtime.apiKeyEnv];
  if (!token) return {};
  return {
    Authorization: `Bearer ${token}`
  };
}

function classifyServiceError(error: unknown, context: string): ServiceError {
  if (error instanceof Error) {
    const message = error.message || context;
    if (/fetch failed|ECONNREFUSED|ENOTFOUND|network/i.test(message)) {
      return { code: "network-unreachable", message, cause: error };
    }
    if (/HTTP|status|failed:/i.test(message)) {
      return { code: "http-error", message, cause: error };
    }
    if (/invalid|json/i.test(message)) {
      return { code: "invalid-response", message, cause: error };
    }
    return { code: "unknown", message, cause: error };
  }

  return {
    code: "unknown",
    message: context,
    cause: error
  };
}

export function createServiceContainer(input?: {
  runtimes?: readonly RuntimeDescriptor[];
  gateways?: ReadonlyMap<string, ModelGateway>;
}): ServiceContainer {
  return {
    ready: true,
    runtimes: input?.runtimes ?? [],
    gateways: input?.gateways ?? new Map<string, ModelGateway>()
  };
}

export function findGatewayByRuntime(
  container: ServiceContainer,
  runtime: ModelRuntimeKind,
): ModelGateway | null {
  for (const gateway of container.gateways.values()) {
    if (gateway.runtime.kind === runtime) return gateway;
  }
  return null;
}

export type MockGatewayOptions = {
  text?: string;
  capabilityOverrides?: Partial<ModelCapabilitySet>;
};

export function createMockModelGateway(
  runtime: RuntimeDescriptor,
  options?: MockGatewayOptions,
): ModelGateway {
  const text = options?.text ?? "Mock gateway response.";
  const capabilities: ModelCapabilitySet = {
    streaming: true,
    nativeToolCalling: false,
    textToolFallback: true,
    longContext: false,
    codeEditing: true,
    fastLocalInference: true,
    ...options?.capabilityOverrides
  };

  return {
    runtime,
    async *stream(request: ModelRequest): AsyncGenerator<ModelChunk> {
      yield {
        type: "text-delta",
        requestId: request.requestId,
        text,
        receivedAt: new Date().toISOString() as TimestampIso
      };
      yield {
        type: "done",
        requestId: request.requestId,
        receivedAt: new Date().toISOString() as TimestampIso
      };
    },
    async complete(request: ModelRequest): Promise<ModelResponse> {
      return {
        requestId: request.requestId,
        runtime: request.runtime,
        modelId: request.modelId,
        text,
        completedAt: new Date().toISOString() as TimestampIso
      };
    },
    async probe(): Promise<ModelCapabilitySet> {
      return capabilities;
    }
  };
}

export function createGatewayMap(
  runtimes: readonly RuntimeDescriptor[],
  registry: RuntimeRegistry,
): ReadonlyMap<string, ModelGateway> {
  const gateways = new Map<string, ModelGateway>();
  for (const runtime of runtimes) {
    const adapter = registry.get(runtime.kind);
    if (!adapter) continue;
    gateways.set(runtime.id, adapter.createGateway(runtime));
  }
  return gateways;
}

export function createRuntimeDescriptors(document: RuntimeConfigDocument): readonly RuntimeDescriptor[] {
  return document.runtimes
    .filter((runtime) => runtime.enabled !== false)
    .map((runtime) => {
      const descriptor: RuntimeDescriptor = {
        id: runtime.id,
        kind: runtime.kind,
        baseUrl: stripTrailingSlash(runtime.baseUrl),
        role: runtime.role ?? "primary"
      };
      if (runtime.apiKey) descriptor.apiKey = runtime.apiKey;
      if (runtime.apiKeyEnv) descriptor.apiKeyEnv = runtime.apiKeyEnv;
      if (runtime.defaultModelId) descriptor.defaultModelId = runtime.defaultModelId;
      if (document.streamIdleTimeoutSec !== undefined) {
        descriptor.streamIdleTimeoutMs = document.streamIdleTimeoutSec * 1000;
      }
      if (document.contextLengthTokens !== undefined) {
        descriptor.contextLengthTokens = document.contextLengthTokens;
      }
      return descriptor;
    });
}

export async function listRuntimeModels(runtime: RuntimeDescriptor): Promise<readonly ListedModel[]> {
  if (runtime.kind === "ollama") {
    return listOllamaModels(runtime);
  }
  const response = await fetch(`${stripTrailingSlash(runtime.baseUrl)}/models`, {
    headers: authHeaders(runtime)
  });
  if (!response.ok) {
    throw new Error(`OpenAI-compatible model list failed: ${response.status} ${response.statusText}`);
  }
  const payload = (await response.json()) as { data?: Array<{ id?: string }> };
  return (payload.data ?? [])
    .map((item) => item.id?.trim())
    .filter((id): id is string => Boolean(id))
    .map((id) => ({ id }));
}

export async function probeRuntimeModel(
  gateway: ModelGateway,
  modelId: string,
): Promise<RuntimeProbeReport> {
  try {
    const listedModels = await listRuntimeModels(gateway.runtime);
    const hasModel = listedModels.some((item) => item.id === modelId);
    if (!hasModel) {
      return {
        runtimeId: gateway.runtime.id,
        modelId,
        reachable: true,
        listedModels,
        error: {
          code: "model-not-found",
          message: `Model '${modelId}' was not returned by runtime '${gateway.runtime.id}'.`
        }
      };
    }

    const capabilities = await gateway.probe(modelId);
    return {
      runtimeId: gateway.runtime.id,
      modelId,
      reachable: true,
      listedModels,
      capabilities
    };
  } catch (error) {
    return {
      runtimeId: gateway.runtime.id,
      modelId,
      reachable: false,
      listedModels: [],
      error: classifyServiceError(error, `Failed to probe runtime '${gateway.runtime.id}'.`)
    };
  }
}

// 5 minutes — generous for slow local inference hardware.
const LOCAL_INFERENCE_TIMEOUT_MS = 300_000;
// If no token arrives within this window, consider the stream hung and abort.
const STREAM_IDLE_TIMEOUT_MS = 45_000;

// Strip <think>...</think> blocks emitted by reasoning models (Qwen3, DeepSeek-R1, etc.).
// Returns only the text that falls outside those blocks.
function stripThinkBlocks(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trimStart();
}

// Streaming think-block filter: maintains state across chunks so the tag boundary
// can fall in the middle of a chunk without leaking thinking text.
function makeThinkFilter() {
  let inThink = false;
  let pending = ""; // partial tag accumulation

  return function filter(chunk: string): string {
    let out = "";
    let i = 0;
    while (i < chunk.length) {
      if (inThink) {
        pending += chunk[i];
        if (pending.endsWith("</think>")) {
          inThink = false;
          pending = "";
        }
        i++;
      } else {
        pending += chunk[i];
        if ("<think>".startsWith(pending)) {
          if (pending === "<think>") {
            inThink = true;
            pending = "";
          }
          // else still accumulating a potential opening tag
        } else {
          // pending did not match — flush it as visible text
          out += pending;
          pending = "";
        }
        i++;
      }
    }
    return out;
  };
}

export function createOpenAICompatibleGateway(runtime: RuntimeDescriptor): ModelGateway {
  const baseUrl = stripTrailingSlash(runtime.baseUrl);

  return {
    runtime,
    async *stream(request: ModelRequest): AsyncGenerator<ModelChunk> {
      const now = () => new Date().toISOString() as TimestampIso;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), LOCAL_INFERENCE_TIMEOUT_MS);
      const thinkFilter = makeThinkFilter();
      let idleTimer: ReturnType<typeof setTimeout> | undefined;

      try {
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          signal: controller.signal,
          headers: { "content-type": "application/json", ...authHeaders(runtime) },
          body: JSON.stringify({
            model: request.modelId,
            messages: request.messages,
            temperature: request.temperature,
            max_tokens: request.maxOutputTokens,
            stream: true
          })
        });

        if (!response.ok) {
          throw new Error(`OpenAI-compatible stream failed: ${response.status} ${response.statusText}`);
        }

        // Connection established — cancel the overall timeout. The per-token idle
        // watchdog below is the only hang-detection needed for the streaming phase.
        clearTimeout(timeoutId);

        const reader = response.body?.getReader();
        if (!reader) throw new Error("Stream body is null.");

        // Per-token idle watchdog: abort if no chunk arrives within the configured idle window.
        const idleMs = runtime.streamIdleTimeoutMs ?? STREAM_IDLE_TIMEOUT_MS;
        const resetIdle = (): void => {
          if (idleTimer !== undefined) clearTimeout(idleTimer);
          idleTimer = setTimeout(() => {
            controller.abort(new Error(`Stream idle for ${idleMs / 1000}s — model may be hung.`));
            void reader.cancel();
          }, idleMs);
        };
        resetIdle();

        const decoder = new TextDecoder();
        let buffer = "";

        for (;;) {
          const { done, value } = await reader.read();
          if (done) { clearTimeout(idleTimer); break; }
          resetIdle();
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const data = trimmed.slice(5).trim();
            if (data === "[DONE]") {
              yield { type: "done", requestId: request.requestId, receivedAt: now() };
              return;
            }
            try {
              const chunk = JSON.parse(data) as {
                choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
              };
              const raw = chunk.choices?.[0]?.delta?.content ?? "";
              if (raw) {
                const visible = thinkFilter(raw);
                if (visible) {
                  yield { type: "text-delta", requestId: request.requestId, text: visible, receivedAt: now() };
                }
              }
              if (chunk.choices?.[0]?.finish_reason != null) {
                yield { type: "done", requestId: request.requestId, receivedAt: now() };
                return;
              }
            } catch { /* skip malformed SSE lines */ }
          }
        }
      } finally {
        clearTimeout(timeoutId);
        if (typeof idleTimer !== "undefined") clearTimeout(idleTimer);
      }
    },
    async complete(request: ModelRequest): Promise<ModelResponse> {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.timeout(LOCAL_INFERENCE_TIMEOUT_MS),
        headers: {
          "content-type": "application/json",
          ...authHeaders(runtime)
        },
        body: JSON.stringify({
          model: request.modelId,
          messages: request.messages,
          temperature: request.temperature,
          max_tokens: request.maxOutputTokens,
          stream: false
        })
      });

      if (!response.ok) {
        throw new Error(`OpenAI-compatible completion failed: ${response.status} ${response.statusText}`);
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
      };
      const content = payload.choices?.[0]?.message?.content;
      const rawText =
        typeof content === "string"
          ? content
          : Array.isArray(content)
            ? content.map((item) => item.text ?? "").join("")
            : "";

      return {
        requestId: request.requestId,
        runtime: request.runtime,
        modelId: request.modelId,
        text: stripThinkBlocks(rawText),
        completedAt: new Date().toISOString() as TimestampIso
      };
    },
    async probe(modelId: string): Promise<ModelCapabilitySet> {
      const listedModels = await listRuntimeModels(runtime);
      const hasModel = listedModels.some((item) => item.id === modelId);

      if (!hasModel) {
        throw new Error(`Model '${modelId}' not found on runtime '${runtime.id}'.`);
      }

      return {
        streaming: true,
        nativeToolCalling: false,
        textToolFallback: true,
        longContext: false,
        codeEditing: true,
        fastLocalInference: runtime.kind === "lmstudio",
        structuredOutput: false,
        imageInput: false,
        multiToolRoundtrip: false,
        ...(hasModel ? {} : {})
      };
    }
  };
}

export function createOpenAICompatibleAdapter(kind: Extract<ModelRuntimeKind, "lmstudio" | "openai-compatible">): ProviderAdapter {
  return {
    kind,
    createGateway(runtime: RuntimeDescriptor): ModelGateway {
      return createOpenAICompatibleGateway(runtime);
    }
  };
}

export function createMLXAdapter(): ProviderAdapter {
  return {
    kind: "mlx",
    createGateway(runtime: RuntimeDescriptor): ModelGateway {
      const oaiGateway = createOpenAICompatibleGateway(runtime);
      return {
        ...oaiGateway,
        async probe(modelId: string): Promise<ModelCapabilitySet> {
          const listedModels = await listRuntimeModels(runtime);
          const hasModel = listedModels.some((m) => m.id === modelId);
          if (!hasModel) throw new Error(`Model '${modelId}' not found on MLX runtime '${runtime.id}'.`);
          return {
            streaming: true,
            nativeToolCalling: false,
            textToolFallback: true,
            longContext: false,
            codeEditing: true,
            fastLocalInference: true,
            structuredOutput: false,
            imageInput: false,
            multiToolRoundtrip: false
          };
        }
      };
    }
  };
}

async function listOllamaModels(runtime: RuntimeDescriptor): Promise<readonly ListedModel[]> {
  const base = stripTrailingSlash(runtime.baseUrl);
  const ollamaRoot = base.endsWith("/v1") ? base.slice(0, -3) : base;
  const response = await fetch(`${ollamaRoot}/api/tags`, { headers: authHeaders(runtime) });
  if (!response.ok) {
    throw new Error(`Ollama model list failed: ${response.status} ${response.statusText}`);
  }
  const payload = (await response.json()) as { models?: Array<{ name?: string }> };
  return (payload.models ?? [])
    .map((m) => m.name?.trim())
    .filter((name): name is string => Boolean(name))
    .map((id) => ({ id }));
}

export function createOllamaAdapter(): ProviderAdapter {
  return {
    kind: "ollama",
    createGateway(runtime: RuntimeDescriptor): ModelGateway {
      const base = stripTrailingSlash(runtime.baseUrl);
      const ollamaRoot = base.endsWith("/v1") ? base.slice(0, -3) : base;

      return {
        runtime,
        async *stream(request: ModelRequest): AsyncGenerator<ModelChunk> {
          const response = await fetch(`${ollamaRoot}/api/chat`, {
            method: "POST",
            headers: { "content-type": "application/json", ...authHeaders(runtime) },
            body: JSON.stringify({ model: request.modelId, messages: request.messages, stream: true })
          });
          if (!response.ok) {
            throw new Error(`Ollama stream failed: ${response.status} ${response.statusText}`);
          }
          const reader = response.body?.getReader();
          if (!reader) throw new Error("Ollama stream body is null.");
          const decoder = new TextDecoder();
          let buffer = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              if (!line.trim()) continue;
              try {
                const chunk = JSON.parse(line) as { message?: { content?: string }; done?: boolean };
                if (chunk.message?.content) {
                  yield { type: "text-delta", requestId: request.requestId, text: chunk.message.content, receivedAt: new Date().toISOString() as TimestampIso };
                }
                if (chunk.done) {
                  yield { type: "done", requestId: request.requestId, receivedAt: new Date().toISOString() as TimestampIso };
                }
              } catch { /* skip malformed lines */ }
            }
          }
        },
        async complete(request: ModelRequest): Promise<ModelResponse> {
          const response = await fetch(`${ollamaRoot}/api/chat`, {
            method: "POST",
            headers: { "content-type": "application/json", ...authHeaders(runtime) },
            body: JSON.stringify({ model: request.modelId, messages: request.messages, stream: false })
          });
          if (!response.ok) {
            throw new Error(`Ollama completion failed: ${response.status} ${response.statusText}`);
          }
          const payload = (await response.json()) as { message?: { content?: string } };
          return {
            requestId: request.requestId,
            runtime: request.runtime,
            modelId: request.modelId,
            text: payload.message?.content ?? "",
            completedAt: new Date().toISOString() as TimestampIso
          };
        },
        async probe(modelId: string): Promise<ModelCapabilitySet> {
          const models = await listOllamaModels(runtime);
          const hasModel = models.some((m) => m.id === modelId || m.id.startsWith(`${modelId}:`));
          if (!hasModel) throw new Error(`Model '${modelId}' not found in Ollama.`);
          return {
            streaming: true,
            nativeToolCalling: false,
            textToolFallback: true,
            longContext: true,
            codeEditing: true,
            fastLocalInference: true,
            structuredOutput: false,
            imageInput: false,
            multiToolRoundtrip: false
          };
        }
      };
    }
  };
}
