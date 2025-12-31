import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/server/auth";
import { getPool } from "@/lib/db/pool";
import { buildBroadQuery, buildInitialQuery } from "@/lib/gmail/queries";
import { getMessageFull, getMessageMetadata, listMessages } from "@/lib/gmail/client";
import { transformMessage } from "@/lib/gmail/transform";
import { applyStructuredExtraction, extractBill, BILL_KEYWORDS, extractStructuredFields } from "@/lib/extraction/parser";
import { redactSnippet } from "@/lib/security/redact";
import { extractMessageHtml, extractMessageText, type GmailMessagePart } from "@/lib/gmail/body";

const querySchema = z.object({
  months: z.coerce.number().int().min(1).max(12).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  mode: z.enum(["broad", "keyword"]).default("broad"),
  includeBody: z.coerce.boolean().optional().default(false)
});

function findMatchedKeywords(text: string) {
  const lowered = text.toLowerCase();
  return BILL_KEYWORDS.filter((keyword) => lowered.includes(keyword));
}

export async function GET(request: NextRequest) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    months: searchParams.get("months") ?? undefined,
    limit: searchParams.get("limit") ?? undefined,
    mode: searchParams.get("mode") ?? undefined,
    includeBody: searchParams.get("includeBody") ?? undefined
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }

  const pool = getPool();
  const account = await pool.query("select id from gmail_accounts where user_id = $1", [user.id]);
  if (!account.rows.length) {
    return NextResponse.json({ error: "Gmail not connected" }, { status: 400 });
  }

  const lookbackDays = parsed.data.months * 30;
  const query = parsed.data.mode === "keyword"
    ? buildInitialQuery(lookbackDays)
    : buildBroadQuery(lookbackDays);

  const list = await listMessages(user.id, query, undefined, parsed.data.limit);
  const messages = list.messages ?? [];

  const results = [] as Array<Record<string, unknown>>;

  for (const message of messages) {
    const metadata = await getMessageMetadata(user.id, message.id);
    const transformed = transformMessage(metadata);
    const combinedText = [transformed.subject, transformed.snippetRedacted].filter(Boolean).join(" ");
    const matchedKeywords = findMatchedKeywords(combinedText);
    const extraction = extractBill({
      messageId: transformed.messageId,
      threadId: transformed.threadId,
      fromEmail: transformed.fromEmail,
      fromName: transformed.fromName ?? null,
      subject: transformed.subject,
      internalDate: transformed.internalDate,
      snippet: transformed.snippetRedacted
    });

    let bodyPreview = "";
    let extractionFromBody = null as ReturnType<typeof extractBill> | null;
    let structured = null as ReturnType<typeof extractStructuredFields> | null;
    let mergedFromBody = null as ReturnType<typeof extractBill> | null;
    let matchedKeywordsBody: string[] = [];

    if (parsed.data.includeBody) {
      const full = await getMessageFull(user.id, message.id);
      const bodyText = extractMessageText(full.payload as GmailMessagePart | undefined);
      const bodyHtml = extractMessageHtml(full.payload as GmailMessagePart | undefined);
      const trimmed = bodyText.slice(0, 5000);
      bodyPreview = redactSnippet(trimmed);
      matchedKeywordsBody = findMatchedKeywords(trimmed);
      if (bodyHtml) {
        structured = extractStructuredFields(bodyHtml);
      }
      if (trimmed) {
        extractionFromBody = extractBill({
          messageId: transformed.messageId,
          threadId: transformed.threadId,
          fromEmail: transformed.fromEmail,
          fromName: transformed.fromName ?? null,
          subject: transformed.subject,
          internalDate: transformed.internalDate,
          snippet: trimmed
        });
        mergedFromBody = applyStructuredExtraction(
          {
            messageId: transformed.messageId,
            threadId: transformed.threadId,
            fromEmail: transformed.fromEmail,
            fromName: transformed.fromName ?? null,
            subject: transformed.subject,
            internalDate: transformed.internalDate,
            snippet: trimmed
          },
          extractionFromBody,
          structured
        );
      }
    }

    const reason = extraction
      ? extraction.amountCents === null || !extraction.dueDate
        ? "Missing amount or due date"
        : "Matched"
      : matchedKeywords.length
        ? "Matched keywords but no extract"
        : "No keyword match";

    results.push({
      messageId: transformed.messageId,
      from: transformed.fromEmail,
      fromName: transformed.fromName ?? null,
      subject: transformed.subject,
      labels: transformed.labels,
      snippet: transformed.snippetRedacted,
      matchedKeywords,
      matchedKeywordsBody,
      extraction,
      structured,
      bodyPreview,
      extractionFromBody,
      mergedFromBody,
      reason
    });
  }

  return NextResponse.json({
    query,
    lookbackDays,
    count: results.length,
    results
  });
}
