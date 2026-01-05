import "server-only";

const PAY_KEYWORDS = ["pay now", "make a payment", "make payment", "pay your bill", "pay bill", "pay"];
const STATEMENT_KEYWORDS = ["view statement", "view bill", "statement", "bill details", "see your bill"];

function decodeEntities(value: string) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .trim();
}

function normalizeText(value: string) {
  return decodeEntities(value)
    .replace(/<[^>]+>/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function unwrapGoogleRedirect(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes("google.com") && parsed.searchParams.has("url")) {
      return parsed.searchParams.get("url") ?? url;
    }
    if (parsed.hostname.includes("google.com") && parsed.searchParams.has("q")) {
      return parsed.searchParams.get("q") ?? url;
    }
  } catch {
    return url;
  }
  return url;
}

function isValidUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function extractActionLinks(html: string) {
  if (!html) {
    return { payUrl: null, statementUrl: null };
  }

  const payCandidates: string[] = [];
  const statementCandidates: string[] = [];
  const anchorRegex = /<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(anchorRegex)) {
    const href = unwrapGoogleRedirect(match[1]);
    if (!isValidUrl(href)) continue;
    const text = normalizeText(match[2]);
    if (!text) continue;

    if (PAY_KEYWORDS.some((keyword) => text.includes(keyword))) {
      payCandidates.push(href);
    }
    if (STATEMENT_KEYWORDS.some((keyword) => text.includes(keyword))) {
      statementCandidates.push(href);
    }
  }

  return {
    payUrl: payCandidates[0] ?? null,
    statementUrl: statementCandidates[0] ?? null
  };
}
