import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/server/auth";
import { getPool } from "@/lib/db/pool";

const querySchema = z.object({
  range: z.enum(["7", "14", "30", "90"]).optional(),
  status: z.enum(["unpaid", "paid", "unknown"]).optional(),
  merchant: z.string().optional(),
  category: z.string().optional(),
  account: z.string().optional()
});

export async function GET(request: NextRequest) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    range: searchParams.get("range") ?? undefined,
    status: searchParams.get("status") ?? undefined,
    merchant: searchParams.get("merchant") ?? undefined,
    category: searchParams.get("category") ?? undefined,
    account: searchParams.get("account") ?? undefined
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }

  const rangeDays = Number(parsed.data.range ?? "30");
  const pool = getPool();

  const filters: string[] = ["user_id = $1", "due_date is not null", "due_date >= current_date", "due_date <= current_date + ($2 * interval '1 day')"];
  const values: Array<string | number> = [user.id, rangeDays];
  let idx = values.length + 1;

  if (parsed.data.status) {
    filters.push(`status = $${idx}`);
    values.push(parsed.data.status);
    idx += 1;
  }
  if (parsed.data.merchant) {
    filters.push(`merchant_norm like $${idx}`);
    values.push(`%${parsed.data.merchant.toLowerCase()}%`);
    idx += 1;
  }
  if (parsed.data.category) {
    filters.push(`category_main = $${idx}`);
    values.push(parsed.data.category);
    idx += 1;
  }
  if (parsed.data.account) {
    filters.push(`account_type = $${idx}`);
    values.push(parsed.data.account);
    idx += 1;
  }

  const billsResult = await pool.query(
    `select id, merchant_display, amount_cents, due_date, status, confidence, source_message_id,
            category_main, category_sub, account_type, pay_url, statement_url
     from bills
     where ${filters.join(" and ")}
     order by due_date asc
     limit 200`,
    values
  );

  const syncResult = await pool.query(
    "select last_scanned_at, initial_sync_completed from gmail_sync_state where user_id = $1",
    [user.id]
  );

  const jobResult = await pool.query(
    "select id, type, status, created_at from jobs where user_id = $1 order by created_at desc limit 1",
    [user.id]
  );

  return NextResponse.json({
    bills: billsResult.rows,
    sync: syncResult.rows[0] ?? null,
    lastJob: jobResult.rows[0] ?? null
  });
}



