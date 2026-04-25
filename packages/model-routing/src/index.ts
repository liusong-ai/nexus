import type { TaskId, TimestampIso } from "@nexus-v1/types";

export type ModelProfile =
  | "planner"
  | "coder"
  | "summarizer"
  | "inspector"
  | "fast-checker"
  | "fallback-general";

export type ModelRuntime = "lmstudio" | "ollama" | "mlx" | "openai-compatible";

export type CapabilitySet = {
  streaming: boolean;
  nativeToolCalling: boolean;
  textToolFallback: boolean;
  longContext: boolean;
  codeEditing: boolean;
  fastLocalInference: boolean;
};

export type ModelBinding = {
  profile: ModelProfile;
  modelId: string;
  runtime: ModelRuntime;
  priority: number;
  warm?: boolean;
  latencyTier?: "low" | "medium" | "high";
  loadCost?: "low" | "medium" | "high";
  capabilities?: Partial<CapabilitySet>;
};

export type RoutingInput = {
  taskId: TaskId;
  profile: ModelProfile;
  explicitModelId?: string;
  requireCapabilities?: Partial<CapabilitySet>;
};

export type RoutingDecision = {
  taskId: TaskId;
  profile: ModelProfile;
  modelId: string;
  runtime: ModelRuntime;
  reason: string;
  fallbackFrom?: string;
  decidedAt: TimestampIso;
};

const capabilityMatch = (
  required: Partial<CapabilitySet> | undefined,
  available: Partial<CapabilitySet> | undefined,
): boolean => {
  if (!required) return true;
  const source = available ?? {};
  for (const [key, value] of Object.entries(required)) {
    if (value && source[key as keyof CapabilitySet] !== true) return false;
  }
  return true;
};

export function modeToProfile(mode: "chat" | "agent" | "plan"): ModelProfile {
  if (mode === "plan") return "planner";
  if (mode === "agent") return "coder";
  return "fallback-general";
}

export function pickModelBinding(
  bindings: readonly ModelBinding[],
  input: RoutingInput,
  now: TimestampIso,
): RoutingDecision | null {
  if (input.explicitModelId) {
    const explicit = bindings.find((binding) => binding.modelId === input.explicitModelId);
    if (explicit && capabilityMatch(input.requireCapabilities, explicit.capabilities)) {
      return {
        taskId: input.taskId,
        profile: input.profile,
        modelId: explicit.modelId,
        runtime: explicit.runtime,
        reason: "explicit-model-override",
        decidedAt: now
      };
    }
  }

  const prioritized = [...bindings]
    .filter((binding) => binding.profile === input.profile)
    .sort((left, right) => left.priority - right.priority);

  const primary = prioritized.find((binding) => capabilityMatch(input.requireCapabilities, binding.capabilities));
  if (primary) {
    return {
      taskId: input.taskId,
      profile: input.profile,
      modelId: primary.modelId,
      runtime: primary.runtime,
      reason: "profile-match",
      decidedAt: now
    };
  }

  const fallback = [...bindings]
    .filter((binding) => binding.profile === "fallback-general")
    .sort((left, right) => left.priority - right.priority)
    .find((binding) => capabilityMatch(input.requireCapabilities, binding.capabilities));

  if (!fallback) return null;

  return {
    taskId: input.taskId,
    profile: input.profile,
    modelId: fallback.modelId,
    runtime: fallback.runtime,
    reason: "fallback-general",
    fallbackFrom: input.profile,
    decidedAt: now
  };
}
