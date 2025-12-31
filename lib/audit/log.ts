import "server-only";
import { getPool } from "@/lib/db/pool";

export async function recordAuditLog(userId: string, action: string, metadata: Record<string, unknown> = {}) {
  const pool = getPool();
  await pool.query(
    "insert into audit_logs (user_id, action, metadata) values ($1, $2, $3)",
    [userId, action, metadata]
  );
}
