import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/server/auth";
import { getPool } from "@/lib/db/pool";
import { getQueueAdapter } from "@/lib/queue";
import { assertScanRateLimit } from "@/lib/rate-limit/scan";
import { recordAuditLog } from "@/lib/audit/log";

const bodySchema = z.object({
  mode: z.enum(["initial", "incremental"]).optional(),
  lookbackMonths: z.coerce.number().int().min(1).max(12).optional(),
  queryMode: z.enum(["broad", "keyword"]).optional()
});

export async function POST(request: Request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const pool = getPool();
  const account = await pool.query("select id from gmail_accounts where user_id = $1", [user.id]);
  if (!account.rows.length) {
    return NextResponse.json({ error: "Gmail not connected" }, { status: 400 });
  }

  await assertScanRateLimit(user.id);

  const stateResult = await pool.query("select initial_sync_completed from gmail_sync_state where user_id = $1", [user.id]);
  const initialSyncCompleted = stateResult.rows[0]?.initial_sync_completed ?? false;

  const lookbackMonths = parsed.data.lookbackMonths;
  const queryMode = parsed.data.queryMode;
  const type = lookbackMonths
    ? "INITIAL_SYNC"
    : parsed.data.mode
      ? parsed.data.mode === "initial"
        ? "INITIAL_SYNC"
        : "INCREMENTAL_SYNC"
      : initialSyncCompleted
        ? "INCREMENTAL_SYNC"
        : "INITIAL_SYNC";

  const queue = getQueueAdapter();
  const payload = {
    ...(lookbackMonths ? { lookbackMonths } : {}),
    ...(queryMode ? { queryMode } : {})
  };
  const job = await queue.enqueue({
    userId: user.id,
    type,
    payload: Object.keys(payload).length ? payload : undefined
  });
  await recordAuditLog(user.id, "scan_enqueued", { type, lookbackMonths: lookbackMonths ?? null, queryMode: queryMode ?? null });

  return NextResponse.json({ jobId: job.id, type });
}
