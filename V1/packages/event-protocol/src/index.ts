import type {
  CallId,
  MessageId,
  RequestId,
  ReviewId,
  SessionId,
  Surface,
  TaskId,
  TimestampIso,
  TraceId
} from "@nexus-v1/types";
import type { PermissionDecision, PolicyMode, RiskLevel } from "@nexus-v1/permission-pipeline";
import type { ReviewGroup } from "@nexus-v1/review-model";
import type { TaskLifecycleState } from "@nexus-v1/task-state";

export type QueryEventType =
  | "session.started"
  | "session.restored"
  | "session.ended"
  | "task.created"
  | "task.state"
  | "task.progress"
  | "task.completed"
  | "task.failed"
  | "task.cancelled"
  | "message.started"
  | "message.delta"
  | "message.completed"
  | "message.classification"
  | "tool.call"
  | "tool.progress"
  | "tool.result"
  | "tool.side_effect"
  | "tool.failed"
  | "permission.request"
  | "permission.resolved"
  | "permission.timeout"
  | "permission.cancelled"
  | "review.changes"
  | "review.preview"
  | "review.applied"
  | "review.reverted"
  | "audit.entry"
  | "system.notice"
  | "system.warning"
  | "system.error";

export type BaseEvent<Type extends QueryEventType, Payload> = {
  version: "v1";
  type: Type;
  timestamp: TimestampIso;
  traceId: TraceId;
  sessionId: SessionId;
  taskId?: TaskId;
  sequence: number;
  payload: Payload;
  source?: "query-engine" | "tool-runtime" | "permission-pipeline" | "surface";
  debugOnly?: boolean;
};

export type SessionStartedPayload = {
  sessionId: SessionId;
  projectId: string;
  workspaceRoot: string;
  surface: Surface;
};

export type SessionRestoredPayload = {
  sessionId: SessionId;
  restoredFrom: "local-store" | "remote-store";
  messageCount: number;
};

export type TaskCreatedPayload = {
  taskId: TaskId;
  mode: "chat" | "agent" | "plan";
  title: string;
  projectId: string;
};

export type TaskStatePayload = {
  from?: TaskLifecycleState | undefined;
  to: TaskLifecycleState;
  reason?: string | undefined;
  summary?: string | undefined;
};

export type TaskProgressPayload = {
  kind: "activity" | "progress";
  label: string;
  percent?: number;
};

export type TaskFailedPayload = {
  errorCode: string;
  message: string;
  recoverable: boolean;
  suggestedAction?: "retry" | "resume";
};

export type TaskCancelledPayload = {
  by: "user" | "system" | "policy";
  duringState: TaskLifecycleState;
};

export type MessageDeltaPayload = {
  messageId: MessageId;
  text: string;
};

export type ToolCallPayload = {
  callId: CallId;
  toolName: string;
  intent: string;
  riskLevel: RiskLevel;
  arguments: Record<string, unknown>;
};

export type ToolResultPayload = {
  callId: CallId;
  toolName: string;
  status: "success" | "failed";
  sourceType: "verified" | "documented" | "inferred";
  summary: string;
  debugRef?: string;
};

export type PermissionRequestPayload = {
  requestId: RequestId;
  callId: CallId;
  toolName: string;
  riskLevel: RiskLevel;
  summary: string;
  scope: {
    workspaceRoot: string;
    targets?: string[];
  };
};

export type PermissionResolvedPayload = {
  requestId: RequestId;
  decision: PermissionDecision;
  resolvedBy: "policy" | "user" | "hook" | "system";
  policyMode: PolicyMode;
};

export type ReviewChangesPayload = ReviewGroup;

export type EventPayloadMap = {
  "session.started": SessionStartedPayload;
  "session.restored": SessionRestoredPayload;
  "session.ended": Record<string, never>;
  "task.created": TaskCreatedPayload;
  "task.state": TaskStatePayload;
  "task.progress": TaskProgressPayload;
  "task.completed": { outcome: "success"; durationMs: number };
  "task.failed": TaskFailedPayload;
  "task.cancelled": TaskCancelledPayload;
  "message.started": { messageId: MessageId; role: "assistant" | "user" | "system" };
  "message.delta": MessageDeltaPayload;
  "message.completed": { messageId: MessageId; finalTextLength: number };
  "message.classification": { hasVerifiedFacts: boolean; hasDocumentedClaims: boolean; hasInference: boolean };
  "tool.call": ToolCallPayload;
  "tool.progress": { callId: CallId; stage: string; summary: string };
  "tool.result": ToolResultPayload;
  "tool.side_effect": { callId: CallId; kind: string; targets: string[]; reversible: boolean };
  "tool.failed": { callId: CallId; toolName: string; errorCode: string; message: string; recoverable: boolean };
  "permission.request": PermissionRequestPayload;
  "permission.resolved": PermissionResolvedPayload;
  "permission.timeout": { requestId: RequestId };
  "permission.cancelled": { requestId: RequestId };
  "review.changes": ReviewChangesPayload;
  "review.preview": { reviewId: ReviewId; itemId?: string };
  "review.applied": {
    reviewId: ReviewId;
    itemIds?: string[];
    changed?: number;
    skipped?: Array<{ itemId: string; reason: string }>;
    affectedPaths?: string[];
  };
  "review.reverted": {
    reviewId: ReviewId;
    itemIds?: string[];
    changed?: number;
    skipped?: Array<{ itemId: string; reason: string }>;
    affectedPaths?: string[];
  };
  "audit.entry": { kind: string; sourceType?: "verified" | "documented" | "inferred"; message: string };
  "system.notice": { message: string; code?: string };
  "system.warning": { message: string; code?: string };
  "system.error": { message: string; code?: string };
};

export type QueryEvent = {
  [Type in QueryEventType]: BaseEvent<Type, EventPayloadMap[Type]>;
}[QueryEventType];

export function createEvent<Type extends QueryEventType>(
  type: Type,
  meta: {
    timestamp: TimestampIso;
    traceId: TraceId;
    sessionId: SessionId;
    sequence: number;
    taskId?: TaskId;
    source?: BaseEvent<Type, EventPayloadMap[Type]>["source"];
    debugOnly?: boolean;
  },
  payload: EventPayloadMap[Type],
): BaseEvent<Type, EventPayloadMap[Type]> {
  const base: BaseEvent<Type, EventPayloadMap[Type]> = {
    version: "v1",
    type,
    timestamp: meta.timestamp,
    traceId: meta.traceId,
    sessionId: meta.sessionId,
    sequence: meta.sequence,
    payload
  };
  if (meta.taskId !== undefined) base.taskId = meta.taskId;
  if (meta.source !== undefined) base.source = meta.source;
  if (meta.debugOnly !== undefined) base.debugOnly = meta.debugOnly;
  return base;
}
