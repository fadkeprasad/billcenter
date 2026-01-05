import "server-only";
import { getPool } from "@/lib/db/pool";
import { buildBroadIncrementalQuery, buildBroadQuery, buildIncrementalQuery, buildInitialQuery } from "@/lib/gmail/queries";
import { getMessageFull, getMessageMetadata, getProfile, listMessages } from "@/lib/gmail/client";
import { extractMessageHtml, extractMessageText, type GmailMessagePart } from "@/lib/gmail/body";
import { extractActionLinks } from "@/lib/gmail/links";
import { transformMessage } from "@/lib/gmail/transform";
import { applyStructuredExtraction, detectPaymentReceipt, extractBill, extractStructuredFields } from "@/lib/extraction/parser";
import type { BillExtraction, MerchantRule } from "@/lib/extraction/types";
import { recordAuditLog } from "@/lib/audit/log";
import { sendDigestEmail } from "@/lib/email/sender";
import { log } from "@/lib/server/logger";
import { getQueueAdapter } from "@/lib/queue";

const MAX_MESSAGES_PER_JOB = 200;
const DEFAULT_LOOKBACK_DAYS = 90;

function resolveQueryMode(payload: Record<string, unknown>) {
  return payload.queryMode === "keyword" ? "keyword" : "broad";
}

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

  if (extraction.amountCents !== null && extraction.dueDate) {
    const existing = await pool.query(
      "select id from bills where user_id = $1 and merchant_norm = $2 and amount_cents = $3 and due_date = $4 limit 1",
      [userId, extraction.merchantNorm, extraction.amountCents, extraction.dueDate]
    );
    if (existing.rows.length) {
      await pool.query(
        `update bills
         set merchant_display = case
           when merchant_display is null or merchant_display = 'Unknown Merchant'
             then $2
           else merchant_display
           end,
           merchant_norm = case
             when merchant_norm is null or merchant_norm = 'unknown merchant'
               then $3
             else merchant_norm
           end,
           category_main = coalesce(category_main, $4),
           category_sub = coalesce(category_sub, $5),
           account_type = coalesce(account_type, $6),
           pay_url = coalesce(pay_url, $7),
           statement_url = coalesce(statement_url, $8),
           confidence = greatest(confidence, $9),
           updated_at = now()
         where id = $1`,
        [
          existing.rows[0].id,
          extraction.merchantDisplay,
          extraction.merchantNorm,
          extraction.categoryMain ?? null,
          extraction.categorySub ?? null,
          extraction.accountType ?? null,
          extraction.payUrl ?? null,
          extraction.statementUrl ?? null,
          extraction.confidence
        ]
      );
      return;
    }
  }

  await pool.query(
    `insert into bills (user_id, merchant_norm, merchant_display, amount_cents, currency, due_date, status, confidence, source_message_id,
                        category_main, category_sub, account_type, pay_url, statement_url)
     values ($1, $2, $3, $4, 'USD', $5, 'unknown', $6, $7, $8, $9, $10, $11, $12)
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
       category_main = coalesce(bills.category_main, excluded.category_main),
       category_sub = coalesce(bills.category_sub, excluded.category_sub),
       account_type = coalesce(bills.account_type, excluded.account_type),
       pay_url = coalesce(bills.pay_url, excluded.pay_url),
       statement_url = coalesce(bills.statement_url, excluded.statement_url),
       confidence = greatest(bills.confidence, excluded.confidence),
       updated_at = now()`,
    [
      userId,
      extraction.merchantNorm,
      extraction.merchantDisplay,
      extraction.amountCents,
      extraction.dueDate,
      extraction.confidence,
      messageId,
      extraction.categoryMain ?? null,
      extraction.categorySub ?? null,
      extraction.accountType ?? null,
      extraction.payUrl ?? null,
      extraction.statementUrl ?? null
    ]
  );
}

async function markBillPaid(userId: string, payment: NonNullable<ReturnType<typeof detectPaymentReceipt>>, sourceMessageId: string) {
  const pool = getPool();
  const paidAt = payment.paidAt ?? new Date();

  const params: Array<string | number> = [userId, payment.merchantNorm];
  let query =
    "select id from bills where user_id = $1 and merchant_norm = $2 and status != 'paid'";

  if (payment.amountCents !== null) {
    params.push(payment.amountCents);
    query += " and amount_cents = $3";
  }

  query += " order by due_date desc nulls last, created_at desc limit 1";
  const existing = await pool.query(query, params);

  if (existing.rows.length) {
    await pool.query(
      `update bills
       set status = 'paid',
           paid_at = $2,
           paid_source_message_id = $3,
           category_main = coalesce(category_main, $4),
           category_sub = coalesce(category_sub, $5),
           account_type = coalesce(account_type, $6),
           updated_at = now()
       where id = $1`,
      [
        existing.rows[0].id,
        paidAt.toISOString(),
        sourceMessageId,
        payment.categoryMain ?? null,
        payment.categorySub ?? null,
        payment.accountType ?? null
      ]
    );
    return;
  }

  if (payment.amountCents === null) return;

  await pool.query(
    `insert into bills (user_id, merchant_norm, merchant_display, amount_cents, currency, status, confidence, paid_at, paid_source_message_id,
                        category_main, category_sub, account_type)
     values ($1, $2, $3, $4, 'USD', 'paid', $5, $6, $7, $8, $9, $10)`,
    [
      userId,
      payment.merchantNorm,
      payment.merchantDisplay,
      payment.amountCents,
      0.6,
      paidAt.toISOString(),
      sourceMessageId,
      payment.categoryMain ?? null,
      payment.categorySub ?? null,
      payment.accountType ?? null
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

    let fullMessage: Awaited<ReturnType<typeof getMessageFull>> | null = null;
    let bodyHtml = "";
    let bodyText = "";

    const loadFullMessage = async () => {
      if (fullMessage) return;
      fullMessage = await getMessageFull(userId, id);
      bodyHtml = extractMessageHtml(fullMessage.payload as GmailMessagePart | undefined);
      bodyText = extractMessageText(fullMessage.payload as GmailMessagePart | undefined);
    };

    const quickText = [transformed.subject, transformed.snippetRedacted].filter(Boolean).join(" ");
    let payment = detectPaymentReceipt(baseCandidate, quickText);

    if (payment && payment.amountCents === null) {
      await loadFullMessage();
      if (bodyText) {
        payment = detectPaymentReceipt(baseCandidate, bodyText) ?? payment;
      }
    }

    if (payment) {
      await markBillPaid(userId, payment, transformed.messageId);
      processed += 1;
      continue;
    }

    let extraction = extractBill(baseCandidate, rule ?? undefined);
    let structured = null as ReturnType<typeof extractStructuredFields> | null;
    let actionLinks: { payUrl: string | null; statementUrl: string | null } = { payUrl: null, statementUrl: null };

    const shouldLoadBody = true;

    if (shouldLoadBody) {
      await loadFullMessage();
      if (!payment && bodyText) {
        const bodyPayment = detectPaymentReceipt(baseCandidate, bodyText);
        if (bodyPayment) {
          await markBillPaid(userId, bodyPayment, transformed.messageId);
          processed += 1;
          continue;
        }
      }
      if (bodyHtml) {
        structured = extractStructuredFields(bodyHtml);
        actionLinks = extractActionLinks(bodyHtml);
        if (extraction) {
          extraction = {
            ...extraction,
            payUrl: extraction.payUrl ?? actionLinks.payUrl ?? null,
            statementUrl: extraction.statementUrl ?? actionLinks.statementUrl ?? null
          };
        }
      }
      if (bodyText) {
        const trimmed = bodyText.slice(0, 5000);
        const secondary = extractBill({ ...baseCandidate, snippet: trimmed }, rule ?? undefined);
        extraction = mergeExtraction(extraction, secondary);
      }
    }

    extraction = applyStructuredExtraction(baseCandidate, extraction, structured);
    if (extraction) {
      extraction = {
        ...extraction,
        payUrl: extraction.payUrl ?? actionLinks.payUrl ?? null,
        statementUrl: extraction.statementUrl ?? actionLinks.statementUrl ?? null
      };
    }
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
  const queryMode = resolveQueryMode(payload);
  const query = queryMode === "keyword" ? buildInitialQuery(lookbackDays) : buildBroadQuery(lookbackDays);

  let list = await listMessages(userId, query, pageToken, MAX_MESSAGES_PER_JOB);
  let messages = list.messages ?? [];
  let nextPageToken = list.nextPageToken;

  if (queryMode === "keyword" && !pageToken && messages.length === 0) {
    const fallback = await listMessages(userId, buildBroadQuery(lookbackDays), undefined, MAX_MESSAGES_PER_JOB);
    messages = fallback.messages ?? [];
    nextPageToken = fallback.nextPageToken;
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
      payload: {
        pageToken: nextPageToken,
        queryMode,
        lookbackMonths: payload.lookbackMonths
      }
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
  const queryMode = resolveQueryMode(payload);
  const query = queryMode === "keyword" ? buildIncrementalQuery(lastScannedAt) : buildBroadIncrementalQuery(lastScannedAt);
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
      payload: { pageToken: list.nextPageToken, queryMode }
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



