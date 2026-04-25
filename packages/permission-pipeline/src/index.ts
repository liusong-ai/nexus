export type PermissionDecision = "allow" | "deny" | "ask";
export type RiskLevel = "low" | "medium" | "high" | "critical";

export type PolicyMode = "readonly" | "interactive" | "auto" | "custom";
export type DecisionResolver = "policy" | "user" | "hook" | "system";
export type PermissionScope = "once" | "task" | "session" | "workspace";

export type PermissionResolution = {
  decision: PermissionDecision;
  reason: string;
  resolvedBy: DecisionResolver;
  policyMode: PolicyMode;
  riskLevel: RiskLevel;
  scope?: PermissionScope;
  override?: boolean;
};

export type PermissionRequest = {
  requestId: string;
  toolName: string;
  summary: string;
  riskLevel: RiskLevel;
  policyMode: PolicyMode;
  readOnly: boolean;
  writesData: boolean;
  networkAccess: boolean;
  processAccess: boolean;
  workspaceBound: boolean;
  workspaceRoot?: string;
  targets?: readonly string[];
  taskId?: string;
  timeoutMs?: number;
};

export type PermissionEvaluator = (request: PermissionRequest) => Promise<PermissionResolution> | PermissionResolution;
export type SyncPermissionEvaluator = (request: PermissionRequest) => PermissionResolution;

export type PermissionOverride = {
  key: string;
  decision: Extract<PermissionDecision, "allow" | "deny">;
  scope: Exclude<PermissionScope, "once">;
  reason: string;
};

export type PermissionEvaluatorOptions = {
  mode: PolicyMode;
  overrides?: readonly PermissionOverride[];
};

const defaultReasons: Record<PermissionDecision, string> = {
  allow: "Tool execution allowed by active policy.",
  deny: "Tool execution denied by active policy.",
  ask: "Tool execution requires explicit user approval."
};

export function createPermissionResolution(
  decision: PermissionDecision,
  request: PermissionRequest,
  overrides?: Partial<Omit<PermissionResolution, "decision" | "policyMode" | "riskLevel">>,
): PermissionResolution {
  return {
    decision,
    reason: overrides?.reason ?? defaultReasons[decision],
    resolvedBy: overrides?.resolvedBy ?? "policy",
    policyMode: request.policyMode,
    riskLevel: request.riskLevel,
    ...(overrides?.scope !== undefined ? { scope: overrides.scope } : {}),
    ...(overrides?.override !== undefined ? { override: overrides.override } : {})
  };
}

export function createPermissionOverrideKey(request: PermissionRequest, scope: Exclude<PermissionScope, "once">): string {
  const targets = request.targets && request.targets.length > 0 ? request.targets.join(",") : "*";
  if (scope === "task") {
    return `task:${request.taskId ?? "unknown"}:${request.toolName}:${targets}`;
  }
  if (scope === "session") {
    return `session:${request.toolName}:${targets}`;
  }
  return `workspace:${request.workspaceRoot ?? "global"}:${request.toolName}:${targets}`;
}

function matchOverride(request: PermissionRequest, override: PermissionOverride): boolean {
  const { targets: _targets, ...rest } = request;
  const requestWithoutTargets: PermissionRequest = {
    ...rest,
    ...(rest.workspaceRoot !== undefined ? { workspaceRoot: rest.workspaceRoot } : {}),
    ...(rest.taskId !== undefined ? { taskId: rest.taskId } : {}),
    ...(rest.timeoutMs !== undefined ? { timeoutMs: rest.timeoutMs } : {})
  };
  return (
    override.key === createPermissionOverrideKey(request, override.scope) ||
    override.key === createPermissionOverrideKey(requestWithoutTargets, override.scope)
  );
}

function evaluateBasePolicy(request: PermissionRequest): PermissionResolution {
  if (request.policyMode === "readonly") {
    if (!request.readOnly || request.writesData || request.networkAccess || request.processAccess) {
      return createPermissionResolution("deny", request, {
        reason: "Readonly mode only permits non-mutating local tools."
      });
    }
    return createPermissionResolution("allow", request, {
      reason: "Readonly mode permits this local read-only tool."
    });
  }

  if (request.policyMode === "interactive") {
    if (request.riskLevel === "low" && request.readOnly && !request.networkAccess && !request.processAccess) {
      return createPermissionResolution("allow", request, {
        reason: "Interactive mode auto-allows low-risk local read-only tools."
      });
    }
    return createPermissionResolution("ask", request, {
      reason: "Interactive mode requires confirmation for non-trivial tools."
    });
  }

  if (request.policyMode === "auto") {
    if (request.riskLevel === "critical") {
      return createPermissionResolution("deny", request, {
        reason: "Auto mode refuses critical-risk tools without an explicit override path."
      });
    }
    if (request.riskLevel === "high" || request.networkAccess || request.processAccess) {
      return createPermissionResolution("ask", request, {
        reason: "Auto mode escalates high-risk, network, or process tools for approval."
      });
    }
    return createPermissionResolution("allow", request, {
      reason: "Auto mode allows low/medium risk tools."
    });
  }

  return createPermissionResolution("ask", request, {
    reason: "Custom policy mode must provide its own approval rule."
  });
}

export function createPermissionEvaluator(options: PermissionEvaluatorOptions): SyncPermissionEvaluator {
  return (request) => {
    const scopedRequest = request.policyMode === options.mode ? request : { ...request, policyMode: options.mode };
    const matched = options.overrides?.find((item) => matchOverride(scopedRequest, item));
    if (matched) {
      return createPermissionResolution(matched.decision, scopedRequest, {
        reason: matched.reason,
        resolvedBy: "policy",
        scope: matched.scope,
        override: true
      });
    }
    return evaluateBasePolicy(scopedRequest);
  };
}

export function defaultPermissionEvaluator(request: PermissionRequest): PermissionResolution {
  return createPermissionEvaluator({ mode: request.policyMode })(request);
}
