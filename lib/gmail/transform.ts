import "server-only";
import { redactSnippet } from "@/lib/security/redact";

export type GmailMessageIndex = {
  messageId: string;
  threadId: string;
  fromEmail: string | null;
  fromName?: string | null;
  subject: string | null;
  internalDate: Date | null;
  labels: string[];
  snippetRedacted: string;
};

function headerValue(headers: { name: string; value: string }[] | undefined, name: string) {
  if (!headers) return null;
  const found = headers.find((header) => header.name.toLowerCase() === name.toLowerCase());
  return found?.value ?? null;
}

function parseFromHeader(fromHeader: string | null) {
  if (!fromHeader) return null;
  const match = fromHeader.match(/<([^>]+)>/);
  if (match) {
    const email = match[1].trim();
    const name = fromHeader.replace(match[0], "").replace(/"/g, "").trim() || null;
    return { email, name };
  }
  if (fromHeader.includes("@")) {
    const parts = fromHeader.split(" ");
    const email = parts[parts.length - 1]?.replace(/[<>]/g, "").trim() ?? null;
    return { email, name: null };
  }
  return { email: null, name: fromHeader.trim() };
}

export function transformMessage(message: {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: { headers?: { name: string; value: string }[] };
}): GmailMessageIndex {
  const headers = message.payload?.headers ?? [];
  const fromHeader = headerValue(headers, "From");
  const subject = headerValue(headers, "Subject");
  const from = parseFromHeader(fromHeader);

  return {
    messageId: message.id,
    threadId: message.threadId,
    fromEmail: from?.email ?? null,
    fromName: from?.name ?? null,
    subject,
    internalDate: message.internalDate ? new Date(Number(message.internalDate)) : null,
    labels: message.labelIds ?? [],
    snippetRedacted: redactSnippet(message.snippet)
  };
}
