"use client";

import { useState } from "react";

export function SettingsForm({
  reminderTimezone,
  reminderTime,
  reminderDaysAhead
}: {
  reminderTimezone: string;
  reminderTime: string;
  reminderDaysAhead: number;
}) {
  const [timezone, setTimezone] = useState(reminderTimezone);
  const [time, setTime] = useState(reminderTime);
  const [daysAhead, setDaysAhead] = useState(reminderDaysAhead.toString());
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);

    const response = await fetch("/api/settings/reminders", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reminder_timezone: timezone,
        reminder_time: time,
        reminder_days_ahead: Number(daysAhead)
      })
    });

    setSaving(false);
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: "Failed to update" }));
      setMessage(error.error ?? "Failed to update");
      return;
    }

    setMessage("Settings saved.");
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <label className="block text-sm">
        Timezone
        <input
          className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
          value={timezone}
          onChange={(event) => setTimezone(event.target.value)}
          required
        />
      </label>
      <label className="block text-sm">
        Reminder time (HH:MM)
        <input
          className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
          value={time}
          onChange={(event) => setTime(event.target.value)}
          required
        />
      </label>
      <label className="block text-sm">
        Days ahead
        <input
          className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
          value={daysAhead}
          onChange={(event) => setDaysAhead(event.target.value)}
          inputMode="numeric"
          required
        />
      </label>
      <button className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-sand" disabled={saving}>
        {saving ? "Saving..." : "Save settings"}
      </button>
      {message ? <div className="text-xs text-slate-600">{message}</div> : null}
    </form>
  );
}
