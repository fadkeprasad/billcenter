"use client";

import { useState } from "react";

const LOOKBACK_OPTIONS = [1, 3, 6, 12];

export function ScanButton({
  mode,
  defaultLookbackMonths = 3,
  showLookback = true
}: {
  mode?: "initial" | "incremental";
  defaultLookbackMonths?: number;
  showLookback?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [lookbackMonths, setLookbackMonths] = useState(defaultLookbackMonths);

  async function handleClick() {
    setLoading(true);
    setMessage(null);
    const payload: Record<string, unknown> = { mode, queryMode: "broad" };
    if (showLookback) {
      payload.lookbackMonths = lookbackMonths;
    }
    const response = await fetch("/api/jobs/enqueue-initial-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    setLoading(false);

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: "Failed to enqueue scan" }));
      setMessage(error.error ?? "Failed to enqueue scan");
      return;
    }

    setMessage("Scan enqueued. Check back soon.");
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {showLookback ? (
          <label className="flex items-center gap-2 text-xs text-slate-600">
            Look back
            <select
              className="rounded-full border border-ink/10 px-3 py-1 text-xs"
              value={lookbackMonths}
              onChange={(event) => setLookbackMonths(Number(event.target.value))}
            >
              {LOOKBACK_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value} month{value === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-sand"
          onClick={handleClick}
          disabled={loading}
          type="button"
        >
          {loading ? "Enqueuing..." : "Run scan"}
        </button>
      </div>
      {message ? <div className="mt-2 text-xs text-slate-600">{message}</div> : null}
    </div>
  );
}
