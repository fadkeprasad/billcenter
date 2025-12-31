import "server-only";
import { getPool } from "@/lib/db/pool";

const DEFAULT_WINDOW_SECONDS = 60;
const DEFAULT_MAX = 3;

export async function assertScanRateLimit(userId: string) {
  const windowSeconds = Number(process.env.SCAN_RATE_LIMIT_WINDOW_SECONDS ?? DEFAULT_WINDOW_SECONDS);
  const max = Number(process.env.SCAN_RATE_LIMIT_MAX ?? DEFAULT_MAX);

  const pool = getPool();
  const result = await pool.query(
    "select count(*)::int as count from jobs where user_id = $1 and type in ('INITIAL_SYNC','INCREMENTAL_SYNC') and created_at > now() - ($2 || ' seconds')::interval",
    [userId, windowSeconds]
  );
  const count = result.rows[0]?.count ?? 0;
  if (count >= max) {
    throw new Error("Rate limit exceeded");
  }
}
