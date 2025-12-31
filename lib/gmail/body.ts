import "server-only";

export type GmailMessagePart = {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailMessagePart[];
};

function decodeBase64(data: string) {
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  const padding = "===".slice((normalized.length + 3) % 4);
  return Buffer.from(normalized + padding, "base64").toString("utf-8");
}

function stripHtml(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function collectTextParts(part: GmailMessagePart, plain: string[], html: string[]) {
  if (part.body?.data && part.mimeType) {
    const decoded = decodeBase64(part.body.data);
    if (part.mimeType === "text/plain") {
      plain.push(decoded);
    } else if (part.mimeType === "text/html") {
      html.push(decoded);
    }
  }

  if (part.parts) {
    for (const child of part.parts) {
      collectTextParts(child, plain, html);
    }
  }
}

export function extractMessageHtml(payload?: GmailMessagePart | null) {
  if (!payload) return "";
  const plain: string[] = [];
  const html: string[] = [];
  collectTextParts(payload, plain, html);
  return html.join("\n").trim();
}

export function extractMessageText(payload?: GmailMessagePart | null) {
  if (!payload) return "";
  const plain: string[] = [];
  const html: string[] = [];
  collectTextParts(payload, plain, html);

  const combined = plain.length ? plain.join("\n") : html.length ? stripHtml(html.join("\n")) : "";
  return combined.replace(/\s+/g, " ").trim();
}
