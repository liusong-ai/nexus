export type TaskLifecycleState =
  | "pending"
  | "classifying"
  | "planning"
  | "inspecting"
  | "acting"
  | "editing"
  | "waiting_approval"
  | "reviewing"
  | "completed"
  | "cancelled"
  | "failed";

export type TaskStateMetadata = {
  summary?: string;
  reason?: string;
  startedAt?: string;
  resumeHint?: string;
  isBlocking?: boolean;
  hasReviewChanges?: boolean;
  approvalRequestId?: string;
  warningCount?: number;
};

export type TaskTransition = {
  from: TaskLifecycleState;
  to: TaskLifecycleState;
};

const allowedTransitions: Readonly<Record<TaskLifecycleState, readonly TaskLifecycleState[]>> = {
  pending: ["classifying"],
  classifying: ["planning", "inspecting", "acting", "failed", "cancelled"],
  planning: ["inspecting", "acting", "failed", "cancelled"],
  inspecting: ["acting", "editing", "waiting_approval", "failed", "cancelled"],
  acting: ["inspecting", "editing", "waiting_approval", "reviewing", "completed", "failed", "cancelled"],
  editing: ["waiting_approval", "reviewing", "completed", "failed", "cancelled"],
  waiting_approval: ["acting", "editing", "reviewing", "failed", "cancelled"],
  reviewing: ["editing", "completed", "failed", "cancelled"],
  completed: [],
  cancelled: [],
  failed: []
};

export function canTransition(from: TaskLifecycleState, to: TaskLifecycleState): boolean {
  return allowedTransitions[from].includes(to);
}

export function assertTransition(from: TaskLifecycleState, to: TaskLifecycleState): TaskTransition {
  if (!canTransition(from, to)) {
    throw new Error(`Invalid task transition: ${from} -> ${to}`);
  }
  return { from, to };
}
