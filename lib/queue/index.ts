import "server-only";
import { PostgresQueue } from "@/lib/queue/postgres";
import type { QueueAdapter } from "@/lib/queue/types";

let adapter: QueueAdapter | null = null;

export function getQueueAdapter() {
  if (!adapter) {
    const name = process.env.QUEUE_ADAPTER ?? "postgres";
    if (name !== "postgres") {
      throw new Error(`Unsupported queue adapter: ${name}`);
    }
    adapter = new PostgresQueue();
  }
  return adapter;
}
