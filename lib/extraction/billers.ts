import "server-only";
import fs from "node:fs";
import path from "node:path";

type BillerEntry = { normalized: string; canonical: string };

const BILLER_PATHS = [
  path.join(process.cwd(), "data", "billers.csv"),
  path.join(process.cwd(), "test_bills", "us_common_billers_top1500_with_variations.csv")
];

let cached: { entries: BillerEntry[] } | null = null;

function normalizeForMatch(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function loadBillers() {
  if (cached) return cached;
  const file = BILLER_PATHS.find((candidate) => fs.existsSync(candidate));
  if (!file) {
    cached = { entries: [] };
    return cached;
  }

  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  if (!lines.length) {
    cached = { entries: [] };
    return cached;
  }

  lines.shift();
  const map = new Map<string, string>();

  for (const line of lines) {
    const parts = line.split(",").map((value) => value.trim()).filter(Boolean);
    if (!parts.length) continue;
    const canonical = parts[0];
    for (const name of parts) {
      const normalized = normalizeForMatch(name);
      if (!normalized) continue;
      if (!map.has(normalized)) {
        map.set(normalized, canonical);
      }
    }
  }

  const entries = Array.from(map.entries())
    .map(([normalized, canonical]) => ({ normalized, canonical }))
    .sort((a, b) => b.normalized.length - a.normalized.length);

  cached = { entries };
  return cached;
}

export function findBillerName(text: string) {
  if (!text) return null;
  const { entries } = loadBillers();
  if (!entries.length) return null;
  const normalizedText = normalizeForMatch(text);
  for (const entry of entries) {
    if (normalizedText.includes(entry.normalized)) {
      return entry.canonical;
    }
  }
  return null;
}
