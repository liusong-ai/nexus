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
