export const V1_RUNTIME_NAME = "Nexus V1";

export type TraceId = string & { readonly brand: "TraceId" };
export type SessionId = string & { readonly brand: "SessionId" };
export type TaskId = string & { readonly brand: "TaskId" };
