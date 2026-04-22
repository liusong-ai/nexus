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
