import type {
  PermissionEvaluator,
  PermissionRequest,
  PermissionResolution,
  PolicyMode,
  RiskLevel
} from "@nexus-v1/permission-pipeline";
import { defaultPermissionEvaluator } from "@nexus-v1/permission-pipeline";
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
  /** Short label shown in the UI tools panel. */
  summary: string;
  /** Full text injected into the model's conversation context. Defaults to summary if absent. */
  output?: string;
  data?: Data;
  sideEffects?: ToolSideEffect[];
  contextModifiers?: ContextModifier[];
  reviewChanges?: ReviewChange[];
};

export type ToolHandlerContext = {
  signal?: AbortSignal;
  dryRun?: boolean;
  workspaceRoot?: string;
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

export type ToolExecutionRequest<Input = Record<string, unknown>> = {
  requestId: string;
  taskId?: string;
  timeoutMs?: number;
  toolName: ToolName;
  input: Input;
  summary: string;
  policyMode: PolicyMode;
  workspaceRoot?: string;
  signal?: AbortSignal;
  dryRun?: boolean;
};

export type ToolExecutionReport<Data = unknown> = {
  intent: ToolIntent;
  permission: PermissionResolution;
  result?: ToolResult<Data>;
};

export type ToolExecutionDependencies = {
  registry: ToolRegistry;
  permissionEvaluator?: PermissionEvaluator;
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

export function createPermissionRequest(
  tool: ToolDefinition<unknown, unknown>,
  request: ToolExecutionRequest,
): PermissionRequest {
  return {
    requestId: request.requestId,
    toolName: tool.name,
    summary: request.summary,
    riskLevel: tool.riskProfile.riskLevel,
    policyMode: request.policyMode,
    readOnly: tool.riskProfile.readOnly,
    writesData: tool.riskProfile.writesData,
    networkAccess: tool.riskProfile.networkAccess,
    processAccess: tool.riskProfile.processAccess,
    workspaceBound: tool.riskProfile.workspaceBound,
    ...(request.workspaceRoot ? { workspaceRoot: request.workspaceRoot } : {})
  };
}

function createIntent(tool: ToolDefinition<unknown, unknown>, request: ToolExecutionRequest): ToolIntent {
  return {
    toolName: tool.name,
    domain: tool.domain,
    input: request.input as Record<string, unknown>,
    summary: request.summary,
    riskProfile: tool.riskProfile
  };
}

export async function executeTool<Data = unknown>(
  deps: ToolExecutionDependencies,
  request: ToolExecutionRequest,
): Promise<ToolExecutionReport<Data>> {
  const tool = deps.registry.get(request.toolName);
  if (!tool) {
    throw new Error(`Tool "${request.toolName}" is not registered.`);
  }

  const intent = createIntent(tool, request);
  const permissionRequest = createPermissionRequest(tool, request);
  const evaluator = deps.permissionEvaluator ?? defaultPermissionEvaluator;
  const permission = await evaluator(permissionRequest);

  if (permission.decision !== "allow") {
    return {
      intent,
      permission
    };
  }

  const handlerContext: ToolHandlerContext = {};
  if (request.signal) handlerContext.signal = request.signal;
  if (request.dryRun !== undefined) handlerContext.dryRun = request.dryRun;
  if (request.workspaceRoot) handlerContext.workspaceRoot = request.workspaceRoot;

  const result = (await tool.handler(request.input, {
    ...handlerContext
  })) as ToolResult<Data>;

  return {
    intent,
    permission,
    result
  };
}
