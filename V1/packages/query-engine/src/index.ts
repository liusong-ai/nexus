import type { QueryEvent } from "@nexus-v1/event-protocol";

export type QueryEngine = {
  run(input: string): AsyncGenerator<QueryEvent>;
};
