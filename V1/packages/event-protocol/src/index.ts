import type { SessionId, TaskId, TraceId } from "@nexus-v1/types";

export type QueryEventType =
  | "session.started"
  | "task.created"
  | "task.state"
  | "message.delta"
  | "tool.call"
  | "permission.request"
  | "review.changes"
  | "audit.entry"
  | "system.notice";

export type QueryEvent = {
  version: "v1";
  type: QueryEventType;
  timestamp: string;
  traceId: TraceId;
  sessionId: SessionId;
  taskId?: TaskId;
  sequence: number;
  payload: unknown;
  debugOnly?: boolean;
};
