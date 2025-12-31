import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/server/auth";
import { getPool } from "@/lib/db/pool";

const bodySchema = z.object({
  reminder_timezone: z.string().min(1),
  reminder_time: z.string().regex(/^\d{2}:\d{2}$/),
  reminder_days_ahead: z.number().int().min(1).max(30)
});

export async function PUT(request: Request) {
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
  await pool.query(
    `insert into user_settings (user_id, reminder_timezone, reminder_time, reminder_days_ahead, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (user_id)
     do update set reminder_timezone = excluded.reminder_timezone,
                   reminder_time = excluded.reminder_time,
                   reminder_days_ahead = excluded.reminder_days_ahead,
                   updated_at = now()`
    ,
    [user.id, parsed.data.reminder_timezone, parsed.data.reminder_time, parsed.data.reminder_days_ahead]
  );

  return NextResponse.json({ ok: true });
}
