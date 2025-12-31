"use client";

import { useState } from "react";

type DebugResult = {
  messageId: string;
  from: string | null;
  fromName: string | null;
  subject: string | null;
  labels: string[];
  snippet: string;
  matchedKeywords: string[];
  extraction: {
    merchantDisplay: string;
    merchantNorm: string;
    amountCents: number | null;
    dueDate: string | null;
    confidence: number;
  } | null;
  bodyPreview: string;
  extractionFromBody: {
    merchantDisplay: string;
    merchantNorm: string;
    amountCents: number | null;
    dueDate: string | null;
    confidence: number;
  } | null;
  structured: {
    merchantDisplay: string | null;
    amountCents: number | null;
    dueDate: string | null;
  } | null;
  mergedFromBody: {
    merchantDisplay: string;
    merchantNorm: string;
    amountCents: number | null;
    dueDate: string | null;
    confidence: number;
  } | null;
  reason: string;
};

export function DebugScanPanel() {
  const [months, setMonths] = useState(3);
  const [limit, setLimit] = useState(10);
  const [mode, setMode] = useState<"broad" | "keyword">("broad");
  const [includeBody, setIncludeBody] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<DebugResult[]>([]);
  const [query, setQuery] = useState<string | null>(null);

  async function runDebugScan() {
    setLoading(true);
    setError(null);
    setResults([]);
    const params = new URLSearchParams({
      months: String(months),
      limit: String(limit),
      mode,
      includeBody: includeBody ? "true" : "false"
    });

    const response = await fetch(`/api/debug/scan?${params.toString()}`);
    setLoading(false);

    if (!response.ok) {
      const payload = await response.json().catch(() => ({ error: "Failed to run debug scan" }));
      setError(payload.error ?? "Failed to run debug scan");
      return;
    }

    const payload = await response.json();
    setQuery(payload.query ?? null);
    setResults(payload.results ?? []);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-ink/10 bg-white/70 p-4">
        <label className="text-xs text-slate-600">
          Look back
          <select
            className="ml-2 rounded-full border border-ink/10 px-3 py-1 text-xs"
            value={months}
            onChange={(event) => setMonths(Number(event.target.value))}
          >
            {[1, 3, 6, 12].map((value) => (
              <option key={value} value={value}>
                {value} month{value === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-600">
          Limit
          <select
            className="ml-2 rounded-full border border-ink/10 px-3 py-1 text-xs"
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          >
            {[5, 10, 20, 30].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-600">
          Mode
          <select
            className="ml-2 rounded-full border border-ink/10 px-3 py-1 text-xs"
            value={mode}
            onChange={(event) => setMode(event.target.value as "broad" | "keyword")}
          >
            <option value="broad">Broad (updates)</option>
            <option value="keyword">Keyword filter</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={includeBody}
            onChange={(event) => setIncludeBody(event.target.checked)}
          />
          Include body (redacted)
        </label>
        <button
          onClick={runDebugScan}
          className="rounded-full bg-ink px-4 py-2 text-xs font-semibold text-sand"
          disabled={loading}
          type="button"
        >
          {loading ? "Scanning..." : "Run debug scan"}
        </button>
      </div>

      {error ? <div className="rounded-xl bg-red-50 p-2 text-xs text-red-600">{error}</div> : null}
      {query ? <div className="text-xs text-slate-500">Gmail query: {query}</div> : null}

      <div className="space-y-4">
        {results.map((item) => (
          <div key={item.messageId} className="rounded-2xl border border-ink/10 bg-white/80 p-4 text-xs">
            <div className="text-sm font-semibold">{item.subject ?? "(no subject)"}</div>
            <div className="text-slate-500">
              From: {item.fromName ? `${item.fromName} <${item.from ?? "unknown"}>` : item.from ?? "unknown"}
            </div>
            <div className="text-slate-500">Labels: {item.labels?.join(", ") || "(none)"}</div>
            <div className="mt-2 text-slate-600">Snippet: {item.snippet || "(empty)"}</div>
            {item.bodyPreview ? (
              <div className="mt-2 text-slate-600">Body preview: {item.bodyPreview}</div>
            ) : null}
            <div className="mt-2">Matched keywords: {item.matchedKeywords.length ? item.matchedKeywords.join(", ") : "(none)"}</div>
            <div className="mt-2 text-slate-600">Reason: {item.reason}</div>
            <div className="mt-2">
              Extraction: {item.extraction ? `amount=${item.extraction.amountCents ?? "--"} due=${item.extraction.dueDate ?? "--"}` : "(none)"}
            </div>
            {item.extractionFromBody ? (
              <div className="mt-1">
                Extraction (body): amount={item.extractionFromBody.amountCents ?? "--"} due={item.extractionFromBody.dueDate ?? "--"}
              </div>
            ) : null}
            {item.structured ? (
              <div className="mt-1">
                Structured: amount={item.structured.amountCents ?? "--"} due={item.structured.dueDate ?? "--"} merchant=
                {item.structured.merchantDisplay ?? "--"}
              </div>
            ) : null}
            {item.mergedFromBody ? (
              <div className="mt-1">
                Merged (body + structured): amount={item.mergedFromBody.amountCents ?? "--"} due={item.mergedFromBody.dueDate ?? "--"}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
