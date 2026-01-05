import { addYears, format, isValid, parse } from "date-fns";
import type { BillExtraction, ExtractionCandidate, MerchantRule, PaymentReceipt } from "@/lib/extraction/types";
import { normalizeMerchant } from "@/lib/extraction/normalize";
import { findBillerName } from "@/lib/extraction/billers";
import { categorizeBill } from "@/lib/extraction/categories";

export const BILL_KEYWORDS = [
  "bill",
  "statement",
  "invoice",
  "amount due",
  "payment due",
  "total due",
  "balance due",
  "due date",
  "past due",
  "statement ready",
  "statement is ready",
  "paperless statement",
  "new statement",
  "minimum due",
  "minimum payment",
  "statement balance",
  "new balance",
  "bill is ready",
  "view statement"
];

export type StructuredFields = {
  amountCents: number | null;
  dueDate: string | null;
  merchantDisplay: string | null;
};

const DUE_WORD_REGEX = /\bdue\b/i;
const PAYMENT_DUE_REGEX = /\bpayment\s+due\b/i;
const PAYMENT_RECEIPT_REGEXES = [
  /\bpayment\s+(received|posted|processed|successful|confirmed|completed)\b/i,
  /\bthank you for your payment\b/i,
  /\bwe received your payment\b/i,
  /\bpayment confirmation\b/i
];
const STRUCTURED_AMOUNT_KEYS = [
  "totalPaymentDue",
  "amountDue",
  "paymentDue",
  "minimumPaymentDue",
  "balance",
  "statementBalance",
  "newBalance",
  "total",
  "amount"
];
const STRUCTURED_DATE_KEYS = ["paymentDueDate", "dueDate", "dateDue", "paymentDue", "billingPeriod"];
const STRUCTURED_MERCHANT_KEYS = ["issuer", "provider", "seller", "merchant", "organization", "brand", "broker"];
const STRUCTURED_MERCHANT_TYPES = new Set([
  "organization",
  "corporation",
  "financialservice",
  "bankorcreditunion",
  "localbusiness",
  "service"
]);

const ORG_KEYWORDS = [
  "bank",
  "card",
  "credit",
  "energy",
  "electric",
  "gas",
  "utility",
  "utilities",
  "water",
  "power",
  "insurance",
  "mobile",
  "wireless",
  "telecom",
  "internet",
  "cable",
  "loan",
  "mortgage",
  "finance",
  "financial",
  "services",
  "company",
  "co",
  "corp",
  "inc",
  "llc",
  "plc",
  "group",
  "holdings",
  "capital",
  "health",
  "medical",
  "hospital",
  "care",
  "clinic",
  "pharmacy",
  "rent",
  "property",
  "apartments",
  "realty",
  "auto",
  "vehicle"
];

const AMOUNT_PATTERNS = [
  /total\s+amount\s+due\s*[:\s]\s*\$?([0-9.,]+)/i,
  /amount\s+due\s*[:\s]\s*\$?([0-9.,]+)/i,
  /payment\s+due\s*[:\s]\s*\$?([0-9.,]+)/i,
  /total\s+due\s*[:\s]\s*\$?([0-9.,]+)/i,
  /minimum\s+payment\s+(?:of\s+)?\$?([0-9.,]+)/i,
  /minimum\s+due\s*[:\s]\s*\$?([0-9.,]+)/i,
  /statement\s+balance\s*[:\s]\s*\$?([0-9.,]+)/i,
  /new\s+balance\s*[:\s]\s*\$?([0-9.,]+)/i,
  /balance\s+due\s*[:\s]\s*\$?([0-9.,]+)/i,
  /total\s*[:\s]\s*\$?([0-9.,]+)/i,
  /\$\s?([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{2})?)/
];

const DATE_PATTERNS: Array<{ regex: RegExp; format: string }> = [
  { regex: /due\s+date\s*[:\s]+([0-9]{1,2}[/.-][0-9]{1,2}[/.-][0-9]{2,4})/i, format: "MM/dd/yyyy" },
  { regex: /due\s*[:\s-]+([0-9]{1,2}[/.-][0-9]{1,2}[/.-][0-9]{4})/i, format: "MM/dd/yyyy" },
  { regex: /due\s*[:\s-]+([0-9]{1,2}[/.-][0-9]{1,2}[/.-][0-9]{2})/i, format: "MM/dd/yy" },
  { regex: /due\s+on\s+([A-Za-z]+\s+\d{1,2},\s+\d{4})/i, format: "MMMM d, yyyy" },
  { regex: /due\s+on\s+([A-Za-z]{3}\s+\d{1,2},\s+\d{4})/i, format: "MMM d, yyyy" },
  { regex: /due\s+by\s+([A-Za-z]+\s+\d{1,2},\s+\d{4})/i, format: "MMMM d, yyyy" },
  { regex: /due\s+by\s+([A-Za-z]{3}\s+\d{1,2},\s+\d{4})/i, format: "MMM d, yyyy" },
  { regex: /due\s+([A-Za-z]+\s+\d{1,2},\s+\d{4})/i, format: "MMMM d, yyyy" },
  { regex: /due\s+([A-Za-z]{3}\s+\d{1,2},\s+\d{4})/i, format: "MMM d, yyyy" },
  { regex: /due\s*[:\s-]+([A-Za-z]+\s+\d{1,2},\s+\d{4})/i, format: "MMMM d, yyyy" },
  { regex: /due\s*[:\s-]+([A-Za-z]{3}\s+\d{1,2},\s+\d{4})/i, format: "MMM d, yyyy" },
  { regex: /due\s+on\s+([A-Za-z]+\s+\d{1,2},\s+\d{2})/i, format: "MMMM d, yy" },
  { regex: /due\s+([A-Za-z]+\s+\d{1,2})/i, format: "MMMM d" },
  { regex: /due\s+([A-Za-z]{3}\s+\d{1,2})/i, format: "MMM d" },
  { regex: /due\s*[:\s-]+([A-Za-z]+\s+\d{1,2})/i, format: "MMMM d" },
  { regex: /due\s*[:\s-]+([A-Za-z]{3}\s+\d{1,2})/i, format: "MMM d" },
  { regex: /([0-9]{4}-[0-9]{2}-[0-9]{2})/i, format: "yyyy-MM-dd" }
];

function titleCase(value: string) {
  return value
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function extractDomainRoot(domain: string) {
  const parts = domain.split(".").filter(Boolean);
  if (parts.length >= 3) {
    const last = parts[parts.length - 1];
    const secondLast = parts[parts.length - 2];
    if (last.length === 2 && secondLast.length <= 3) {
      return parts[parts.length - 3];
    }
    return secondLast;
  }
  return parts[0] ?? domain;
}

function looksLikePersonName(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return false;
  const lowered = trimmed.toLowerCase();
  if (ORG_KEYWORDS.some((word) => lowered.includes(word))) return false;
  if (/[0-9@]/.test(trimmed)) return false;
  if (/&/.test(trimmed)) return false;

  const cleaned = trimmed.replace(/[^a-zA-Z\s]/g, " ").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length < 2 || parts.length > 3) return false;
  return parts.every((part) => part.length >= 2 && part[0] === part[0].toUpperCase());
}

function extractMerchant(candidate: ExtractionCandidate, billerMatch?: string | null) {
  if (billerMatch) {
    return billerMatch;
  }

  const combinedText = [candidate.subject, candidate.snippet, candidate.fromName, candidate.fromEmail]
    .filter(Boolean)
    .join(" ");
  const listMatch = findBillerName(combinedText);
  if (listMatch) {
    return listMatch;
  }

  if (candidate.subject) {
    const match = candidate.subject.match(/^(?:your|from)\s+([A-Za-z0-9&\s.-]{3,})\s+(?:bill|statement|invoice)/i);
    if (match) {
      return match[1].trim();
    }
  }

  if (candidate.fromName && !looksLikePersonName(candidate.fromName)) {
    return candidate.fromName.trim();
  }

  if (candidate.fromEmail) {
    const domain = candidate.fromEmail.split("@")[1] ?? candidate.fromEmail;
    const root = extractDomainRoot(domain.toLowerCase());
    return titleCase(root.replace(/[-_]/g, " ") );
  }

  return "Unknown Merchant";
}

function extractAmount(text: string, rule?: MerchantRule) {
  if (rule?.regex_amount) {
    const match = new RegExp(rule.regex_amount, "i").exec(text);
    if (match && match[1]) {
      return parseAmount(match[1]);
    }
  }

  for (const regex of AMOUNT_PATTERNS) {
    const match = regex.exec(text);
    if (match && match[1]) {
      return parseAmount(match[1]);
    }
  }
  return null;
}

function parseAmount(value: string) {
  const cleaned = value.replace(/[^0-9.-]/g, "");
  const amount = Number.parseFloat(cleaned);
  if (Number.isNaN(amount)) return null;
  return Math.round(amount * 100);
}

function extractAmountFromValue(value: unknown): number | null {
  if (typeof value === "number") {
    return Math.round(value * 100);
  }
  if (typeof value === "string") {
    return parseAmount(value);
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return (
      extractAmountFromValue(obj.value) ??
      extractAmountFromValue(obj.amount) ??
      extractAmountFromValue(obj.price) ??
      extractAmountFromValue(obj.priceSpecification)
    );
  }
  return null;
}

function extractDateFromValue(value: unknown): string | null {
  if (typeof value === "string") {
    return normalizeDate(value);
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return extractDateFromValue(obj.value) ?? extractDateFromValue(obj.date) ?? extractDateFromValue(obj.startDate);
  }
  return null;
}

function extractMerchantFromValue(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length ? trimmed : null;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const name = obj.name ?? obj.legalName ?? obj.brand;
    if (typeof name === "string" && name.trim()) {
      return name.trim();
    }
  }
  return null;
}

function extractJsonLdObjects(html: string) {
  const objects: Record<string, unknown>[] = [];
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(scriptRegex)) {
    const raw = match[1].trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        objects.push(...(parsed.filter((item) => item && typeof item === "object") as Record<string, unknown>[]));
      } else if (parsed && typeof parsed === "object") {
        objects.push(parsed as Record<string, unknown>);
      }
    } catch {
      continue;
    }
  }
  return objects;
}

function collectObjects(value: unknown, objects: Record<string, unknown>[]) {
  if (!value) return;
  if (Array.isArray(value)) {
    for (const item of value) {
      collectObjects(item, objects);
    }
    return;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    objects.push(obj);
    for (const key of Object.keys(obj)) {
      collectObjects(obj[key], objects);
    }
  }
}

function typeMatches(obj: Record<string, unknown>) {
  const typeValue = obj["@type"] ?? obj.type;
  if (typeof typeValue === "string") {
    return STRUCTURED_MERCHANT_TYPES.has(typeValue.toLowerCase()) || typeValue.toLowerCase().includes("invoice") || typeValue.toLowerCase().includes("bill");
  }
  if (Array.isArray(typeValue)) {
    return typeValue.some((item) => typeof item === "string" && (item.toLowerCase().includes("invoice") || item.toLowerCase().includes("bill")));
  }
  return false;
}

function decodeEntities(value: string) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .trim();
}

function extractMicrodata(html: string) {
  const values: Array<{ prop: string; value: string }> = [];
  const metaRegex = /<meta[^>]*itemprop=["']([^"']+)["'][^>]*content=["']([^"']+)["'][^>]*>/gi;
  for (const match of html.matchAll(metaRegex)) {
    values.push({ prop: match[1], value: decodeEntities(match[2]) });
  }

  const tagRegex = /<[^>]*itemprop=["']([^"']+)["'][^>]*>([^<]{1,200})<\/[^>]+>/gi;
  for (const match of html.matchAll(tagRegex)) {
    values.push({ prop: match[1], value: decodeEntities(match[2]) });
  }

  let amountCents: number | null = null;
  let dueDate: string | null = null;
  let merchantDisplay: string | null = null;

  for (const entry of values) {
    if (!amountCents && STRUCTURED_AMOUNT_KEYS.includes(entry.prop)) {
      amountCents = parseAmount(entry.value);
    }
    if (!dueDate && STRUCTURED_DATE_KEYS.includes(entry.prop)) {
      dueDate = normalizeDate(entry.value);
    }
    if (!merchantDisplay && STRUCTURED_MERCHANT_KEYS.includes(entry.prop)) {
      merchantDisplay = entry.value;
    }
  }

  if (!amountCents && !dueDate && !merchantDisplay) {
    return null;
  }

  return { amountCents, dueDate, merchantDisplay };
}

export function extractStructuredFields(html: string): StructuredFields | null {
  if (!html) return null;
  const jsonObjects = extractJsonLdObjects(html);
  const allObjects: Record<string, unknown>[] = [];
  for (const obj of jsonObjects) {
    collectObjects(obj, allObjects);
  }

  let amountCents: number | null = null;
  let dueDate: string | null = null;
  let merchantDisplay: string | null = null;

  for (const obj of allObjects) {
    const matchesType = typeMatches(obj);
    for (const key of STRUCTURED_AMOUNT_KEYS) {
      if (amountCents === null && key in obj) {
        const candidate = extractAmountFromValue(obj[key]);
        if (candidate != null) amountCents = candidate;
      }
    }
    for (const key of STRUCTURED_DATE_KEYS) {
      if (!dueDate && key in obj) {
        const candidate = extractDateFromValue(obj[key]);
        if (candidate) dueDate = candidate;
      }
    }
    for (const key of STRUCTURED_MERCHANT_KEYS) {
      if (!merchantDisplay && key in obj) {
        const candidate = extractMerchantFromValue(obj[key]);
        if (candidate) merchantDisplay = candidate;
      }
    }
    if (!merchantDisplay && matchesType) {
      const candidate = extractMerchantFromValue(obj);
      if (candidate) merchantDisplay = candidate;
    }
  }

  const microdata = extractMicrodata(html);
  if (microdata) {
    amountCents = amountCents ?? microdata.amountCents;
    dueDate = dueDate ?? microdata.dueDate;
    merchantDisplay = merchantDisplay ?? microdata.merchantDisplay;
  }

  if (!amountCents && !dueDate && !merchantDisplay) {
    return null;
  }

  return { amountCents, dueDate, merchantDisplay };
}

function extractDueDate(text: string, rule?: MerchantRule) {
  if (rule?.regex_due_date) {
    const match = new RegExp(rule.regex_due_date, "i").exec(text);
    if (match && match[1]) {
      return normalizeDate(match[1]);
    }
  }

  for (const pattern of DATE_PATTERNS) {
    const match = pattern.regex.exec(text);
    if (match && match[1]) {
      const candidate = normalizeDate(match[1], pattern.format);
      if (candidate) return candidate;
    }
  }

  return null;
}

function normalizeDate(value: string, formatHint?: string) {
  if (formatHint) {
    let parsed = parse(value, formatHint, new Date());
    if (isValid(parsed)) {
      if (formatHint === "MMM d" || formatHint === "MMMM d") {
        const now = new Date();
        if (parsed.getTime() < now.getTime() - 3 * 24 * 60 * 60 * 1000) {
          parsed = addYears(parsed, 1);
        }
      }
      return format(parsed, "yyyy-MM-dd");
    }
  }

  const parsed = new Date(value);
  if (isValid(parsed)) return format(parsed, "yyyy-MM-dd");
  return null;
}

function isCandidate(text: string) {
  const lowered = text.toLowerCase();
  return BILL_KEYWORDS.some((keyword) => lowered.includes(keyword));
}

export function detectPaymentReceipt(candidate: ExtractionCandidate, text: string): PaymentReceipt | null {
  if (!text) return null;
  const lowered = text.toLowerCase();
  if (PAYMENT_DUE_REGEX.test(lowered)) {
    return null;
  }
  const isReceipt = PAYMENT_RECEIPT_REGEXES.some((regex) => regex.test(lowered));
  if (!isReceipt) {
    return null;
  }

  const billerMatch = findBillerName(text);
  const merchantDisplay = extractMerchant(candidate, billerMatch);
  const merchantNorm = normalizeMerchant(merchantDisplay);
  const amountCents = extractAmount(text);
  const paidAt = candidate.internalDate ?? null;
  const categories = categorizeBill({
    merchantDisplay,
    subject: candidate.subject ?? undefined,
    snippet: candidate.snippet ?? undefined,
    fromEmail: candidate.fromEmail ?? undefined
  });

  return {
    merchantDisplay,
    merchantNorm,
    amountCents,
    paidAt,
    categoryMain: categories.categoryMain,
    categorySub: categories.categorySub,
    accountType: categories.accountType
  };
}

export function applyStructuredExtraction(
  candidate: ExtractionCandidate,
  primary: BillExtraction | null,
  structured: StructuredFields | null
): BillExtraction | null {
  if (!structured) return primary;

  const structuredMerchant = structured.merchantDisplay
    ? findBillerName(structured.merchantDisplay) ?? structured.merchantDisplay
    : null;
  const merchantDisplay = primary?.merchantDisplay ?? structuredMerchant ?? extractMerchant(candidate);
  const categories =
    primary?.categoryMain && primary?.categorySub && primary?.accountType
      ? { categoryMain: primary.categoryMain, categorySub: primary.categorySub, accountType: primary.accountType }
      : categorizeBill({
          merchantDisplay,
          subject: candidate.subject ?? undefined,
          snippet: candidate.snippet ?? undefined,
          fromEmail: candidate.fromEmail ?? undefined
        });
  const merchantNorm = normalizeMerchant(merchantDisplay);
  const amountCents = primary?.amountCents ?? structured.amountCents ?? null;
  const dueDate = primary?.dueDate ?? structured.dueDate ?? null;
  const payUrl = primary?.payUrl ?? null;
  const statementUrl = primary?.statementUrl ?? null;

  if (!primary && amountCents === null && !dueDate && !structured.merchantDisplay) {
    return null;
  }

  let confidence = primary?.confidence ?? 0.2;
  if (structured.amountCents != null) confidence += 0.2;
  if (structured.dueDate) confidence += 0.2;
  if (structured.merchantDisplay) confidence += 0.05;

  return {
    merchantDisplay,
    merchantNorm,
    amountCents,
    dueDate,
    confidence: Math.min(confidence, 1),
    categoryMain: categories.categoryMain,
    categorySub: categories.categorySub,
    accountType: categories.accountType,
    payUrl,
    statementUrl
  };
}

export function extractBill(candidate: ExtractionCandidate, rule?: MerchantRule): BillExtraction | null {
  const combinedText = [candidate.subject, candidate.snippet].filter(Boolean).join(" ");
  const amountCents = extractAmount(combinedText, rule);
  const dueDate = extractDueDate(combinedText, rule);
  const billerMatch = findBillerName([combinedText, candidate.fromName, candidate.fromEmail].filter(Boolean).join(" ") );
  const keywordMatch = isCandidate(combinedText) || Boolean(billerMatch);
  const hasDueWord = DUE_WORD_REGEX.test(combinedText);

  if (!keywordMatch && !(amountCents != null && dueDate && hasDueWord)) {
    return null;
  }

  const merchantDisplay = extractMerchant(candidate, billerMatch);
  const categories = categorizeBill({
    merchantDisplay,
    subject: candidate.subject ?? undefined,
    snippet: candidate.snippet ?? undefined,
    fromEmail: candidate.fromEmail ?? undefined
  });
  const merchantNorm = normalizeMerchant(merchantDisplay);

  let confidence = 0.15;
  if (keywordMatch) confidence += 0.2;
  if (hasDueWord) confidence += 0.1;
  if (amountCents != null) confidence += 0.35;
  if (dueDate) confidence += 0.25;
  if (merchantDisplay) confidence += 0.05;

  return {
    merchantDisplay,
    merchantNorm,
    amountCents,
    dueDate,
    confidence: Math.min(confidence, 1),
    categoryMain: categories.categoryMain,
    categorySub: categories.categorySub,
    accountType: categories.accountType
  };
}
