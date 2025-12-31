import "server-only";
import { getPool } from "@/lib/db/pool";
import { buildBroadQuery, buildIncrementalQuery, buildInitialQuery } from "@/lib/gmail/queries";
import { getMessageFull, getMessageMetadata, getProfile, listMessages } from "@/lib/gmail/client";
import { extractMessageHtml, extractMessageText, type GmailMessagePart } from "@/lib/gmail/body";
import { transformMessage } from "@/lib/gmail/transform";
import { applyStructuredExtraction, extractBill, extractStructuredFields } from "@/lib/extraction/parser";
import type { BillExtraction, MerchantRule } from "@/lib/extraction/types";
import { recordAuditLog } from "@/lib/audit/log";
import { sendDigestEmail } from "@/lib/email/sender";
import { log } from "@/lib/server/logger";
import { getQueueAdapter } from "@/lib/queue";

const MAX_MESSAGES_PER_JOB = 200;
const DEFAULT_LOOKBACK_DAYS = 90;

function resolveLookbackDays(payload: Record<string, unknown>) {
  const raw = payload.lookbackMonths;
  const months = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(months) || months <= 0) {
    return DEFAULT_LOOKBACK_DAYS;
  }
  const clamped = Math.min(Math.max(Math.trunc(months), 1), 12);
  return clamped * 30;
}

function mergeExtraction(primary: BillExtraction | null, secondary: BillExtraction | null) {
  if (primary && secondary) {
    return {
      ...primary,
      amountCents: primary.amountCents ?? secondary.amountCents,
      dueDate: primary.dueDate ?? secondary.dueDate,
      confidence: Math.max(primary.confidence, secondary.confidence)
    };
  }
  return primary ?? secondary;
}

async function loadMerchantRules(userId: string): Promise<MerchantRule[]> {
  const pool = getPool();
  const result = await pool.query(
    "select id, merchant_norm, sender_domains, regex_due_date, regex_amount, notes from merchant_rules where user_id = $1",
    [userId]
  );
  return result.rows as MerchantRule[];
}

function findRuleForSender(rules: MerchantRule[], fromEmail: string | null) {
  if (!fromEmail) return null;
  const domain = fromEmail.split("@")[1]?.toLowerCase();
  if (!domain) return null;
  return rules.find((rule) => (rule.sender_domains ?? []).map((d) => d.toLowerCase()).includes(domain)) ?? null;
}

async function upsertMessageIndex(userId: string, message: ReturnType<typeof transformMessage>) {
  const pool = getPool();
  await pool.query(
    `insert into gmail_messages_index (user_id, message_id, thread_id, from_email, subject, internal_date, labels, snippet_redacted)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (user_id, message_id)
     do update set thread_id = excluded.thread_id,
                   from_email = excluded.from_email,
                   subject = excluded.subject,
                   internal_date = excluded.internal_date,
                   labels = excluded.labels,
                   snippet_redacted = excluded.snippet_redacted`,
    [
      userId,
      message.messageId,
      message.threadId,
      message.fromEmail,
      message.subject,
      message.internalDate ? message.internalDate.toISOString() : null,
      message.labels,
      message.snippetRedacted
    ]
  );
}

async function insertBill(userId: string, messageId: string, extraction: ReturnType<typeof extractBill>) {
  if (!extraction) return;
  const pool = getPool();
  await pool.query(
    `insert into bills (user_id, merchant_norm, merchant_display, amount_cents, currency, due_date, status, confidence, source_message_id)
     values ($1, $2, $3, $4, 'USD', $5, 'unknown', $6, $7)
     on conflict (user_id, source_message_id)
     do update set
       merchant_display = case
         when bills.merchant_display is null or bills.merchant_display = 'Unknown Merchant'
           then excluded.merchant_display
         else bills.merchant_display
       end,
       merchant_norm = case
         when bills.merchant_norm is null or bills.merchant_norm = 'unknown merchant'
           then excluded.merchant_norm
         else bills.merchant_norm
       end,
       amount_cents = coalesce(bills.amount_cents, excluded.amount_cents),
       due_date = coalesce(bills.due_date, excluded.due_date),
       confidence = greatest(bills.confidence, excluded.confidence),
       updated_at = now()`,
    [
      userId,
      extraction.merchantNorm,
      extraction.merchantDisplay,
      extraction.amountCents,
      extraction.dueDate,
      extraction.confidence,
      messageId
    ]
  );
}

async function updateSyncState(userId: string, updates: { lastHistoryId?: string | null; lastScannedAt?: Date; initialSyncCompleted?: boolean }) {
  const pool = getPool();
  await pool.query(
    `insert into gmail_sync_state (user_id, last_history_id, last_scanned_at, initial_sync_completed, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (user_id)
     do update set last_history_id = coalesce($2, gmail_sync_state.last_history_id),
                   last_scanned_at = coalesce($3, gmail_sync_state.last_scanned_at),
                   initial_sync_completed = coalesce($4, gmail_sync_state.initial_sync_completed),
                   updated_at = now()`
    ,
    [userId, updates.lastHistoryId ?? null, updates.lastScannedAt?.toISOString() ?? null, updates.initialSyncCompleted ?? null]
  );
}

async function processMessages(userId: string, messageIds: { id: string }[], rules: MerchantRule[]) {
  let processed = 0;
  for (const { id } of messageIds) {
    if (processed >= MAX_MESSAGES_PER_JOB) break;
    const metadata = await getMessageMetadata(userId, id);
    const transformed = transformMessage(metadata);
    await upsertMessageIndex(userId, transformed);

    const rule = findRuleForSender(rules, transformed.fromEmail);
    const baseCandidate = {
      messageId: transformed.messageId,
      threadId: transformed.threadId,
      fromEmail: transformed.fromEmail,
      fromName: transformed.fromName ?? null,
      subject: transformed.subject,
      internalDate: transformed.internalDate,
      snippet: transformed.snippetRedacted
    };

    let extraction = extractBill(baseCandidate, rule ?? undefined);
    let structured = null as ReturnType<typeof extractStructuredFields> | null;

    if (!extraction || extraction.amountCents === null || !extraction.dueDate) {
      const full = await getMessageFull(userId, id);
      const bodyHtml = extractMessageHtml(full.payload as GmailMessagePart | undefined);
      if (bodyHtml) {
        structured = extractStructuredFields(bodyHtml);
      }
      const bodyText = extractMessageText(full.payload as GmailMessagePart | undefined);
      if (bodyText) {
        const trimmed = bodyText.slice(0, 5000);
        const secondary = extractBill({ ...baseCandidate, snippet: trimmed }, rule ?? undefined);
        extraction = mergeExtraction(extraction, secondary);
      }
    }

    extraction = applyStructuredExtraction(baseCandidate, extraction, structured);
    await insertBill(userId, transformed.messageId, extraction);
    processed += 1;
  }

  return processed;
}

export async function handleInitialSync(userId: string, payload: Record<string, unknown>) {
  await recordAuditLog(userId, "scan_started", { type: "initial" });
  const rules = await loadMerchantRules(userId);
  const lookbackDays = resolveLookbackDays(payload);
  const pageToken = payload.pageToken as string | undefined;
  const useBroad = payload.broad === true;
  const query = useBroad ? buildBroadQuery(lookbackDays) : buildInitialQuery(lookbackDays);

  let list = await listMessages(userId, query, pageToken, MAX_MESSAGES_PER_JOB);
  let messages = list.messages ?? [];
  let nextPageToken = list.nextPageToken;
  let broadened = useBroad;

  if (!useBroad && !pageToken && messages.length === 0) {
    const fallback = await listMessages(userId, buildBroadQuery(lookbackDays), undefined, MAX_MESSAGES_PER_JOB);
    messages = fallback.messages ?? [];
    nextPageToken = fallback.nextPageToken;
    broadened = true;
  }

  const processed = await processMessages(userId, messages, rules);

  const profile = await getProfile(userId);
  await updateSyncState(userId, {
    lastHistoryId: profile.historyId ?? null,
    lastScannedAt: new Date(),
    initialSyncCompleted: true
  });

  if (nextPageToken) {
    const queue = getQueueAdapter();
    await queue.enqueue({
      userId,
      type: "INITIAL_SYNC",
      payload: { pageToken: nextPageToken, broad: broadened }
    });
  }

  await recordAuditLog(userId, "scan_completed", { type: "initial", processed });
}

export async function handleIncrementalSync(userId: string, payload: Record<string, unknown>) {
  await recordAuditLog(userId, "scan_started", { type: "incremental" });
  const pool = getPool();
  const stateResult = await pool.query("select last_scanned_at from gmail_sync_state where user_id = $1", [userId]);
  const lastScannedAt = stateResult.rows[0]?.last_scanned_at ? new Date(stateResult.rows[0].last_scanned_at) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const rules = await loadMerchantRules(userId);
  const query = buildIncrementalQuery(lastScannedAt);
  const pageToken = payload.pageToken as string | undefined;

  const list = await listMessages(userId, query, pageToken, MAX_MESSAGES_PER_JOB);
  const messages = list.messages ?? [];
  const processed = await processMessages(userId, messages, rules);

  const profile = await getProfile(userId);
  await updateSyncState(userId, {
    lastHistoryId: profile.historyId ?? null,
    lastScannedAt: new Date()
  });

  if (list.nextPageToken) {
    const queue = getQueueAdapter();
    await queue.enqueue({
      userId,
      type: "INCREMENTAL_SYNC",
      payload: { pageToken: list.nextPageToken }
    });
  }

  await recordAuditLog(userId, "scan_completed", { type: "incremental", processed });
}

export async function handleReminderDigest(userId: string) {
  const pool = getPool();
  const settingsResult = await pool.query(
    "select reminder_timezone, reminder_time, reminder_days_ahead from user_settings where user_id = $1",
    [userId]
  );

  const settings = settingsResult.rows[0] ?? {
    reminder_timezone: "UTC",
    reminder_time: "09:00",
    reminder_days_ahead: 3
  };

  const billsResult = await pool.query(
    `select id, merchant_display, amount_cents, due_date
     from bills
     where user_id = $1
       and status != 'paid'
       and due_date is not null
       and due_date <= current_date + ($2 * interval '1 day')
       and due_date >= current_date
     order by due_date asc`,
    [userId, settings.reminder_days_ahead]
  );

  if (!billsResult.rows.length) {
    log("info", "reminder_digest_empty", { userId });
    return;
  }

  const emailResult = await pool.query("select email_address from gmail_accounts where user_id = $1", [userId]);
  const email = emailResult.rows[0]?.email_address;
  if (!email) {
    log("warn", "reminder_missing_email", { userId });
    return;
  }

  const scheduledFor = new Date();
  scheduledFor.setUTCHours(0, 0, 0, 0);
  const reminderRows = [] as { id: string; bill_id: string }[];

  for (const bill of billsResult.rows) {
    const insert = await pool.query(
      `insert into reminders (user_id, bill_id, channel, scheduled_for, status)
       values ($1, $2, 'email', $3, 'pending')
       on conflict (user_id, bill_id, channel, scheduled_for) do nothing
       returning id, bill_id`,
      [userId, bill.id, scheduledFor.toISOString()]
    );
    reminderRows.push(...insert.rows);
  }

  if (!reminderRows.length) {
    return;
  }

  await sendDigestEmail({
    to: email,
    timezone: settings.reminder_timezone,
    reminderTime: settings.reminder_time,
    bills: billsResult.rows.map((bill: { merchant_display: string; amount_cents: number; due_date: string }) => ({
      merchant: bill.merchant_display,
      amountCents: bill.amount_cents,
      dueDate: bill.due_date
    }))
  });

  await pool.query(
    "update reminders set status = 'sent', sent_at = now() where user_id = $1 and scheduled_for = $2",
    [userId, scheduledFor.toISOString()]
  );

  await recordAuditLog(userId, "reminders_sent", { count: billsResult.rows.length });
}



