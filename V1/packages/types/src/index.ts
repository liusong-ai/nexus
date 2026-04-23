export const V1_RUNTIME_NAME = "Nexus V1";

type Brand<Value, Name extends string> = Value & { readonly brand: Name };

export type TraceId = Brand<string, "TraceId">;
export type SessionId = Brand<string, "SessionId">;
export type TaskId = Brand<string, "TaskId">;
export type MessageId = Brand<string, "MessageId">;
export type CallId = Brand<string, "CallId">;
export type RequestId = Brand<string, "RequestId">;
export type ReviewId = Brand<string, "ReviewId">;
export type TimestampIso = Brand<string, "TimestampIso">;

export type Surface = "cli" | "ide-bridge" | "web" | "print";

export type Result<Ok, Err> =
  | { ok: true; value: Ok }
  | { ok: false; error: Err };

export function asTimestampIso(value: string): TimestampIso {
  return value as TimestampIso;
}
