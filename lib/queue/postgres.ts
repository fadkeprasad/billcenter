import "server-only";
import { getPool } from "@/lib/db/pool";
import type { JobRecord, QueueAdapter } from "@/lib/queue/types";

function mapRow(row: Record<string, unknown>): JobRecord {
  return {
    id: row.id as string,
    user_id: row.user_id as string,
    type: row.type as JobRecord["type"],
    payload: (row.payload as Record<string, unknown>) ?? {},
    status: row.status as JobRecord["status"],
    attempts: Number(row.attempts ?? 0),
    run_at: row.run_at as string,
    locked_at: (row.locked_at as string) ?? null,
    last_error: (row.last_error as string) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string
  };
}

export class PostgresQueue implements QueueAdapter {
  async enqueue({ userId, type, payload = {}, runAt }: { userId: string; type: JobRecord["type"]; payload?: Record<string, unknown>; runAt?: Date }) {
    const pool = getPool();
    const result = await pool.query(
      "insert into jobs (user_id, type, payload, run_at) values ($1, $2, $3, coalesce($4, now())) returning *",
      [userId, type, payload, runAt ? runAt.toISOString() : null]
    );
    return mapRow(result.rows[0]);
  }

  async lockNext() {
    const pool = getPool();
    const result = await pool.query(
      "with next_job as (select id from jobs where status = 'pending' and run_at <= now() order by run_at asc limit 1 for update skip locked) update jobs set status = 'processing', locked_at = now(), attempts = attempts + 1, updated_at = now() from next_job where jobs.id = next_job.id returning jobs.*"
    );
    if (!result.rows.length) {
      return null;
    }
    return mapRow(result.rows[0]);
  }

  async markComplete(jobId: string) {
    const pool = getPool();
    await pool.query("update jobs set status = 'completed', updated_at = now() where id = $1", [jobId]);
  }

  async markFailed(jobId: string, errorMessage: string, retryAt?: Date) {
    const pool = getPool();
    await pool.query(
      "update jobs set status = $2, last_error = $3, run_at = coalesce($4, run_at), updated_at = now() where id = $1",
      [jobId, retryAt ? "pending" : "failed", errorMessage.slice(0, 500), retryAt ? retryAt.toISOString() : null]
    );
  }
}
