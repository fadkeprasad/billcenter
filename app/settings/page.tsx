import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { getPool } from "@/lib/db/pool";
import { SettingsForm } from "@/components/SettingsForm";

export default async function SettingsPage() {
  const user = await requireUser();
  const pool = getPool();

  const result = await pool.query(
    "select reminder_timezone, reminder_time, reminder_days_ahead from user_settings where user_id = $1",
    [user.id]
  );
  const settings = result.rows[0] ?? {
    reminder_timezone: "UTC",
    reminder_time: "09:00",
    reminder_days_ahead: 3
  };

  return (
    <main className="px-6 py-12 md:px-16">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-semibold">Settings</h1>
            <p className="text-sm text-slate-600">Control reminders and scanning defaults.</p>
          </div>
          <Link href="/dashboard" className="text-sm underline">Back to dashboard</Link>
        </header>

        <div className="rounded-3xl border border-ink/10 bg-white/80 p-6 shadow-lg">
          <SettingsForm
            reminderTimezone={settings.reminder_timezone}
            reminderTime={settings.reminder_time}
            reminderDaysAhead={settings.reminder_days_ahead}
          />
        </div>
      </div>
    </main>
  );
}
