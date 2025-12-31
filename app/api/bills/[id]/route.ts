import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/server/auth";
import { getPool } from "@/lib/db/pool";
import { normalizeMerchant } from "@/lib/extraction/normalize";

const paramsSchema = z.object({
  id: z.string().uuid()
});

const bodySchema = z.object({
  merchant_display: z.string().min(1).max(200),
  amount_cents: z.number().int().min(0),
  due_date: z.string().regex(/\d{4}-\d{2}-\d{2}/),
  status: z.enum(["unpaid", "paid", "unknown"])
});

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const paramsParsed = paramsSchema.safeParse(context.params);
  if (!paramsParsed.success) {
    return NextResponse.json({ error: "Invalid bill id" }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const pool = getPool();
  const merchantNorm = normalizeMerchant(parsed.data.merchant_display);

  const updateResult = await pool.query(
    `update bills
     set merchant_display = $1,
         merchant_norm = $2,
         amount_cents = $3,
         due_date = $4,
         status = $5,
         updated_at = now()
     where id = $6 and user_id = $7
     returning id, source_message_id`,
    [
      parsed.data.merchant_display,
      merchantNorm,
      parsed.data.amount_cents,
      parsed.data.due_date,
      parsed.data.status,
      paramsParsed.data.id,
      user.id
    ]
  );

  if (!updateResult.rows.length) {
    return NextResponse.json({ error: "Bill not found" }, { status: 404 });
  }

  const messageId = updateResult.rows[0].source_message_id as string | null;
  if (messageId) {
    const messageResult = await pool.query(
      "select from_email from gmail_messages_index where user_id = $1 and message_id = $2",
      [user.id, messageId]
    );
    const fromEmail = messageResult.rows[0]?.from_email as string | undefined;
    const domain = fromEmail?.split("@")[1]?.toLowerCase();

    if (domain) {
      await pool.query(
        `insert into merchant_rules (user_id, merchant_norm, sender_domains, notes, updated_at)
         values ($1, $2, $3, 'user-corrected', now())
         on conflict (user_id, merchant_norm)
         do update set sender_domains = (select array(select distinct unnest(merchant_rules.sender_domains || excluded.sender_domains))),
                       notes = 'user-corrected',
                       updated_at = now()`,
        [user.id, merchantNorm, [domain]]
      );
    }
  }

  return NextResponse.json({ ok: true });
}
