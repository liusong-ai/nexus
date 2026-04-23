export type PermissionDecision = "allow" | "deny" | "ask";
export type RiskLevel = "low" | "medium" | "high" | "critical";

export type PolicyMode = "readonly" | "interactive" | "auto" | "custom";
export type DecisionResolver = "policy" | "user" | "hook" | "system";

export type PermissionResolution = {
  decision: PermissionDecision;
  reason: string;
  resolvedBy: DecisionResolver;
  policyMode: PolicyMode;
  riskLevel: RiskLevel;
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
};

export type PermissionEvaluator = (request: PermissionRequest) => Promise<PermissionResolution> | PermissionResolution;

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
    ...(overrides?.override !== undefined ? { override: overrides.override } : {})
  };
}

export function defaultPermissionEvaluator(request: PermissionRequest): PermissionResolution {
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
