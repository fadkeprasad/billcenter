import "server-only";

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const CARD_REGEX = /\b\d{12,19}\b/g;

export function redactSnippet(snippet: string | null | undefined) {
  if (!snippet) return "";
  return snippet
    .replace(EMAIL_REGEX, "[redacted-email]")
    .replace(CARD_REGEX, "[redacted-number]")
    .slice(0, 240);
}
