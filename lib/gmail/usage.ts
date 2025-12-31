import "server-only";
import { getPool } from "@/lib/db/pool";

export async function recordGmailUsage(userId: string, count = 1) {
  const pool = getPool();
  await pool.query(
    `insert into gmail_api_usage (user_id, day, count, updated_at)
     values ($1, current_date, $2, now())
     on conflict (user_id, day)
     do update set count = gmail_api_usage.count + excluded.count,
                   updated_at = now()`
    ,
    [userId, count]
  );
}
