import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { getPool } from "@/lib/db/pool";
import { BillEditForm } from "@/components/BillEditForm";

export default async function BillDetailPage({ params }: { params: { id: string } }) {
  const user = await requireUser();
  const pool = getPool();

  const result = await pool.query(
    `select b.id, b.merchant_display, b.amount_cents, b.due_date, b.status, b.confidence, b.source_message_id,
            b.category_main, b.category_sub, b.account_type, b.pay_url, b.statement_url,
            m.subject, m.from_email
     from bills b
     left join gmail_messages_index m
       on m.user_id = b.user_id and m.message_id = b.source_message_id
     where b.id = $1 and b.user_id = $2`,
    [params.id, user.id]
  );

  if (!result.rows.length) {
    return (
      <main className="px-6 py-12 md:px-16">
        <div className="mx-auto max-w-3xl">Bill not found.</div>
      </main>
    );
  }

  const bill = result.rows[0];
  const gmailLink = bill.source_message_id
    ? `https://mail.google.com/mail/u/0/#all/${bill.source_message_id}`
    : null;
  const dueDate =
    bill.due_date instanceof Date
      ? bill.due_date.toISOString().slice(0, 10)
      : bill.due_date
        ? new Date(bill.due_date).toISOString().slice(0, 10)
        : "";

  return (
    <main className="px-6 py-12 md:px-16">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-semibold">Edit bill</h1>
            <p className="text-sm text-slate-600">Confirm the extracted details and mark as paid.</p>
          </div>
          <Link href="/dashboard" className="text-sm underline">Back to dashboard</Link>
        </header>

        <div className="rounded-3xl border border-ink/10 bg-white/80 p-6 shadow-lg">
          <BillEditForm
            billId={bill.id}
            merchantDisplay={bill.merchant_display}
            amountCents={bill.amount_cents}
            dueDate={dueDate}
            status={bill.status}
            categoryMain={bill.category_main}
            categorySub={bill.category_sub}
            accountType={bill.account_type}
            payUrl={bill.pay_url}
            statementUrl={bill.statement_url}
          />
        </div>

        <div className="rounded-3xl border border-ink/10 bg-white/80 p-6 text-sm text-slate-600 shadow-lg">
          <div>Source: {bill.subject ?? "Unknown subject"}</div>
          <div>From: {bill.from_email ?? "Unknown sender"}</div>
          <div>Confidence: {Math.round((bill.confidence ?? 0) * 100)}%</div>
          {gmailLink ? (
            <a href={gmailLink} target="_blank" rel="noreferrer" className="mt-2 inline-block underline">
              View source email in Gmail
            </a>
          ) : null}
        </div>
      </div>
    </main>
  );
}
