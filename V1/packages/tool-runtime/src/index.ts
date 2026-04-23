import type { RiskLevel } from "@nexus-v1/permission-pipeline";
import type { ReviewChange } from "@nexus-v1/review-model";

export type ToolName = string;
export type ToolDomain =
  | "file"
  | "shell"
  | "system"
  | "external"
  | "agent"
  | "communication"
  | "workspace";

export type ToolRiskProfile = {
  riskLevel: RiskLevel;
  readOnly: boolean;
  writesData: boolean;
  networkAccess: boolean;
  processAccess: boolean;
  reversible: boolean;
  workspaceBound: boolean;
};

export type ToolIntent<Input = Record<string, unknown>> = {
  toolName: ToolName;
  domain: ToolDomain;
  input: Input;
  summary: string;
  riskProfile: ToolRiskProfile;
};

export type ToolSideEffect =
  | {
      kind: "file_write" | "file_delete";
      targets: string[];
      reversible: boolean;
    }
  | {
      kind: "command_execute" | "network_call";
      targets: string[];
      reversible: boolean;
    };

export type ContextModifier = {
  kind: "append_context" | "replace_context" | "annotate_context";
  summary: string;
  payload: unknown;
};

export type ToolResult<Data = unknown> = {
  status: "success" | "failed";
  summary: string;
  data?: Data;
  sideEffects?: ToolSideEffect[];
  contextModifiers?: ContextModifier[];
  reviewChanges?: ReviewChange[];
};

export type ToolHandlerContext = {
  signal?: AbortSignal;
  dryRun?: boolean;
};

export type ToolDefinition<Input = Record<string, unknown>, Data = unknown> = {
  name: ToolName;
  domain: ToolDomain;
  description: string;
  inputSchema?: unknown;
  riskProfile: ToolRiskProfile;
  supportsDryRun?: boolean;
  producesReview?: boolean;
  handler: (input: Input, context: ToolHandlerContext) => Promise<ToolResult<Data>> | ToolResult<Data>;
};

export function defineTool<Input = Record<string, unknown>, Data = unknown>(
  definition: ToolDefinition<Input, Data>,
): ToolDefinition<Input, Data> {
  return definition;
}

export class ToolRegistry {
  readonly #tools = new Map<ToolName, ToolDefinition<unknown, unknown>>();

  register<Input, Data>(tool: ToolDefinition<Input, Data>): void {
    if (this.#tools.has(tool.name)) {
      throw new Error(`Tool "${tool.name}" is already registered.`);
    }
    this.#tools.set(tool.name, tool as ToolDefinition<unknown, unknown>);
  }

  get(name: ToolName): ToolDefinition<unknown, unknown> | undefined {
    return this.#tools.get(name);
  }

  list(): ToolDefinition<unknown, unknown>[] {
    return [...this.#tools.values()];
  }
}
