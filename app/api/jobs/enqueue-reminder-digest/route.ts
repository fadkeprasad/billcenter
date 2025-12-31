import { NextResponse } from "next/server";
import { getPool } from "@/lib/db/pool";
import { getQueueAdapter } from "@/lib/queue";

function isDueNow(timezone: string, reminderTime: string) {
  const [targetHour, targetMinute] = reminderTime.split(":").map(Number);
  const formatter = new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: timezone
  });
  const parts = formatter.formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return hour === targetHour && minute === targetMinute;
}

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const provided = request.headers.get("x-cron-secret");
    if (provided !== secret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const pool = getPool();
  const settingsResult = await pool.query(
    "select user_id, reminder_timezone, reminder_time from user_settings"
  );

  const queue = getQueueAdapter();
  let enqueued = 0;

  for (const row of settingsResult.rows) {
    const timezone = row.reminder_timezone as string;
    const reminderTime = row.reminder_time as string;
    if (!isDueNow(timezone, reminderTime)) {
      continue;
    }

    const recent = await pool.query(
      "select id from jobs where user_id = $1 and type = 'REMINDER_DIGEST' and created_at > now() - interval '20 hours' limit 1",
      [row.user_id]
    );
    if (recent.rows.length) {
      continue;
    }

    await queue.enqueue({ userId: row.user_id as string, type: "REMINDER_DIGEST" });
    enqueued += 1;
  }

  return NextResponse.json({ enqueued });
}
