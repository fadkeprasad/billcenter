import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { getPool } from "@/lib/db/pool";
import { ScanButton } from "@/components/ScanButton";
import { ACCOUNT_TYPES, CATEGORY_TREE } from "@/lib/extraction/categories";

function formatAmount(cents: number | null) {
  if (cents === null || cents === undefined) return "--";
  return `$${(cents / 100).toFixed(2)}`;
}

function formatDueDate(value: string | Date | null) {
  if (!value) return "No due date";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString();
}

function formatMonth(value: Date | string | null) {
  if (!value) return "--";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short" });
}

export default async function DashboardPage({
  searchParams
}: {
  searchParams: { range?: string; status?: string; merchant?: string; category?: string; account?: string };
}) {
  const user = await requireUser();
  const pool = getPool();

  const range = ["7", "14", "30", "90"].includes(searchParams.range ?? "") ? searchParams.range ?? "30" : "30";
  const status = ["paid", "unpaid", "unknown"].includes(searchParams.status ?? "") ? searchParams.status : "unpaid";
  const merchant = searchParams.merchant?.trim().toLowerCase();
  const category = searchParams.category?.trim();
  const account = searchParams.account?.trim();

  const filters: string[] = [
    "user_id = $1",
    "due_date is not null",
    "due_date >= current_date",
    "due_date <= current_date + ($2 * interval '1 day')"
  ];
  const values: Array<string | number> = [user.id, Number(range)];
  let idx = values.length + 1;

  if (status) {
    filters.push(`status = $${idx}`);
    values.push(status);
    idx += 1;
  }
  if (category) {
    filters.push(`category_main = $${idx}`);
    values.push(category);
    idx += 1;
  }
  if (account) {
    filters.push(`account_type = $${idx}`);
    values.push(account);
    idx += 1;
  }
  if (merchant) {
    filters.push(`merchant_norm like $${idx}`);
    values.push(`%${merchant}%`);
    idx += 1;
  }

  const billsResult = await pool.query(
    `select id, merchant_display, amount_cents, due_date, status, confidence, category_main, category_sub, account_type, pay_url, statement_url
     from bills
     where ${filters.join(" and ")}
     order by due_date asc
     limit 200`,
    values
  );

  const paidFilters: string[] = ["user_id = $1", "status = 'paid'"];
  const paidValues: Array<string | number> = [user.id];
  let paidIdx = paidValues.length + 1;

  if (category) {
    paidFilters.push(`category_main = $${paidIdx}`);
    paidValues.push(category);
    paidIdx += 1;
  }
  if (account) {
    paidFilters.push(`account_type = $${paidIdx}`);
    paidValues.push(account);
    paidIdx += 1;
  }
  if (merchant) {
    paidFilters.push(`merchant_norm like $${paidIdx}`);
    paidValues.push(`%${merchant}%`);
    paidIdx += 1;
  }

  const paidResult = await pool.query(
    `select id, merchant_display, amount_cents, paid_at, status, category_main, category_sub, account_type, pay_url, statement_url
     from bills
     where ${paidFilters.join(" and ")}
       and coalesce(paid_at, updated_at) >= (current_date - interval '90 days')
     order by coalesce(paid_at, updated_at) desc
     limit 50`,
    paidValues
  );

  const summaryResult = await pool.query(
    `select
       coalesce(sum(amount_cents) filter (where status != 'paid' and due_date >= current_date and due_date <= current_date + interval '30 days'), 0) as unpaid_total,
       count(*) filter (where status != 'paid' and due_date >= current_date and due_date <= current_date + interval '30 days') as unpaid_count,
       min(due_date) filter (where status != 'paid') as next_due,
       coalesce(sum(amount_cents) filter (where status = 'paid' and coalesce(paid_at, updated_at) >= date_trunc('month', now())), 0) as paid_month_total
     from bills
     where user_id = $1`,
    [user.id]
  );

  const categoryTotals = await pool.query(
    `select coalesce(category_main, 'Other') as category, sum(amount_cents) as total
     from bills
     where user_id = $1
       and status = 'paid'
       and coalesce(paid_at, updated_at) >= (current_date - interval '90 days')
       and amount_cents is not null
     group by category
     order by total desc
     limit 8`,
    [user.id]
  );

  const accountTotals = await pool.query(
    `select coalesce(account_type, 'other') as account_type, sum(amount_cents) as total
     from bills
     where user_id = $1
       and status = 'paid'
       and coalesce(paid_at, updated_at) >= (current_date - interval '90 days')
       and amount_cents is not null
     group by account_type
     order by total desc
     limit 8`,
    [user.id]
  );

  const merchantTotals = await pool.query(
    `select merchant_display, sum(amount_cents) as total
     from bills
     where user_id = $1
       and status = 'paid'
       and coalesce(paid_at, updated_at) >= (current_date - interval '90 days')
       and amount_cents is not null
     group by merchant_display
     order by total desc
     limit 6`,
    [user.id]
  );

  const monthlyTotals = await pool.query(
    `select date_trunc('month', coalesce(paid_at, updated_at)) as month, sum(amount_cents) as total
     from bills
     where user_id = $1
       and status = 'paid'
       and amount_cents is not null
     group by month
     order by month desc
     limit 6`,
    [user.id]
  );

  const syncResult = await pool.query(
    "select last_scanned_at, initial_sync_completed from gmail_sync_state where user_id = $1",
    [user.id]
  );
  const jobResult = await pool.query(
    "select type, status, created_at from jobs where user_id = $1 order by created_at desc limit 1",
    [user.id]
  );

  const summary = summaryResult.rows[0] ?? {};
  const unpaidTotal = Number(summary.unpaid_total ?? 0);
  const unpaidCount = Number(summary.unpaid_count ?? 0);
  const paidMonthTotal = Number(summary.paid_month_total ?? 0);

  return (
    <main className="px-6 py-12 md:px-16">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-3xl font-semibold">Bill Center</h1>
            <p className="text-sm text-slate-600">Your unpaid bills, paid history, and spending insights.</p>
          </div>
          <div className="flex items-center gap-3">
            <ScanButton mode={syncResult.rows[0]?.initial_sync_completed ? "incremental" : "initial"} />
            <Link href="/settings" className="text-sm underline">Settings</Link>
          </div>
        </header>

        <section className="rounded-3xl border border-ink/10 bg-white/80 p-6 shadow-lg">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <div>Last scan: {syncResult.rows[0]?.last_scanned_at ? new Date(syncResult.rows[0].last_scanned_at).toLocaleString() : "Not yet"}</div>
            <div>Latest job: {jobResult.rows[0] ? `${jobResult.rows[0].type} (${jobResult.rows[0].status})` : "None"}</div>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-3xl border border-ink/10 bg-white/80 p-5 shadow-lg">
            <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Unpaid (30 days)</div>
            <div className="mt-3 text-2xl font-semibold">{formatAmount(unpaidTotal)}</div>
            <div className="text-xs text-slate-500">{unpaidCount} bills</div>
          </div>
          <div className="rounded-3xl border border-ink/10 bg-white/80 p-5 shadow-lg">
            <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Next due date</div>
            <div className="mt-3 text-2xl font-semibold">{formatDueDate(summary.next_due ?? null)}</div>
            <div className="text-xs text-slate-500">Earliest unpaid bill</div>
          </div>
          <div className="rounded-3xl border border-ink/10 bg-white/80 p-5 shadow-lg">
            <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Paid this month</div>
            <div className="mt-3 text-2xl font-semibold">{formatAmount(paidMonthTotal)}</div>
            <div className="text-xs text-slate-500">Auto-marked when payments arrive</div>
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-[2fr,1fr]">
          <div className="rounded-3xl border border-ink/10 bg-white/80 p-6 shadow-lg">
            <div className="text-sm font-semibold">Spending by category (last 90 days)</div>
            <div className="mt-4 space-y-2 text-sm text-slate-700">
              {categoryTotals.rows.length ? (
                categoryTotals.rows.map((row: { category: string; total: number }) => (
                  <div key={row.category} className="flex items-center justify-between">
                    <span>{row.category}</span>
                    <span className="font-semibold">{formatAmount(Number(row.total))}</span>
                  </div>
                ))
              ) : (
                <div className="text-xs text-slate-500">No paid bills yet.</div>
              )}
            </div>
          </div>
          <div className="rounded-3xl border border-ink/10 bg-white/80 p-6 shadow-lg">
            <div className="text-sm font-semibold">Account types</div>
            <div className="mt-4 space-y-2 text-sm text-slate-700">
              {accountTotals.rows.length ? (
                accountTotals.rows.map((row: { account_type: string; total: number }) => (
                  <div key={row.account_type} className="flex items-center justify-between">
                    <span>{row.account_type}</span>
                    <span className="font-semibold">{formatAmount(Number(row.total))}</span>
                  </div>
                ))
              ) : (
                <div className="text-xs text-slate-500">No paid bills yet.</div>
              )}
            </div>
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-[2fr,1fr]">
          <div className="rounded-3xl border border-ink/10 bg-white/80 p-6 shadow-lg">
            <div className="text-sm font-semibold">Monthly paid totals</div>
            <div className="mt-4 space-y-2 text-sm text-slate-700">
              {monthlyTotals.rows.length ? (
                monthlyTotals.rows.map((row: { month: string; total: number }) => (
                  <div key={row.month} className="flex items-center justify-between">
                    <span>{formatMonth(row.month)}</span>
                    <span className="font-semibold">{formatAmount(Number(row.total))}</span>
                  </div>
                ))
              ) : (
                <div className="text-xs text-slate-500">No paid bills yet.</div>
              )}
            </div>
          </div>
          <div className="rounded-3xl border border-ink/10 bg-white/80 p-6 shadow-lg">
            <div className="text-sm font-semibold">Top merchants (90 days)</div>
            <div className="mt-4 space-y-2 text-sm text-slate-700">
              {merchantTotals.rows.length ? (
                merchantTotals.rows.map((row: { merchant_display: string; total: number }) => (
                  <div key={row.merchant_display} className="flex items-center justify-between">
                    <span>{row.merchant_display}</span>
                    <span className="font-semibold">{formatAmount(Number(row.total))}</span>
                  </div>
                ))
              ) : (
                <div className="text-xs text-slate-500">No paid bills yet.</div>
              )}
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Upcoming</div>
            {[{ label: "7 days", value: "7" }, { label: "14 days", value: "14" }, { label: "30 days", value: "30" }, { label: "90 days", value: "90" }].map((option) => (
              <Link key={option.value} href={`/dashboard?range=${option.value}`} className="text-sm underline">
                {option.label}
              </Link>
            ))}
            <div className="text-xs text-slate-500">Status:</div>
            {["unpaid", "unknown", "paid"].map((value) => (
              <Link key={value} href={`/dashboard?range=${range}&status=${value}`} className="text-sm underline">
                {value}
              </Link>
            ))}
            <form action="/dashboard" method="get" className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="range" value={range} />
              <input type="hidden" name="status" value={status} />
              <select name="category" defaultValue={category ?? ""} className="rounded-full border border-ink/10 px-3 py-1 text-xs">
                <option value="">All categories</option>
                {CATEGORY_TREE.map((node) => (
                  <option key={node.main} value={node.main}>{node.main}</option>
                ))}
              </select>
              <select name="account" defaultValue={account ?? ""} className="rounded-full border border-ink/10 px-3 py-1 text-xs">
                <option value="">All account types</option>
                {ACCOUNT_TYPES.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
              <input
                name="merchant"
                defaultValue={merchant ?? ""}
                placeholder="Merchant"
                className="w-40 rounded-full border border-ink/10 px-3 py-1 text-xs"
              />
              <button className="rounded-full border border-ink/20 px-3 py-1 text-xs">Apply</button>
            </form>
          </div>

          <div className="rounded-3xl border border-ink/10 bg-white/80 p-6 shadow-lg">
            {billsResult.rows.length ? (
              <div className="divide-y divide-ink/10">
                {billsResult.rows.map((bill) => (
                  <div key={bill.id} className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between">
                    <div>
                      <div className="text-base font-semibold">{bill.merchant_display}</div>
                      <div className="text-xs text-slate-500">
                        Due {formatDueDate(bill.due_date)} • {bill.category_main ?? "Other"} / {bill.category_sub ?? "Other"}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="text-sm font-semibold">{formatAmount(bill.amount_cents)}</div>
                      <div className="text-xs text-slate-500">{bill.status}</div>
                      <div className="text-xs text-slate-500">{bill.account_type ?? "other"}</div>
                      {bill.pay_url ? (
                        <a href={bill.pay_url} target="_blank" rel="noreferrer" className="text-sm underline">
                          Pay
                        </a>
                      ) : null}
                      {bill.statement_url ? (
                        <a href={bill.statement_url} target="_blank" rel="noreferrer" className="text-sm underline">
                          Statement
                        </a>
                      ) : null}
                      <Link href={`/bills/${bill.id}`} className="text-sm underline">Confirm/edit</Link>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-sm text-slate-600">No bills found for this range.</div>
            )}
          </div>
        </section>

        <section className="space-y-4">
          <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Paid (last 90 days)</div>
          <div className="rounded-3xl border border-ink/10 bg-white/80 p-6 shadow-lg">
            {paidResult.rows.length ? (
              <div className="divide-y divide-ink/10">
                {paidResult.rows.map((bill) => (
                  <div key={bill.id} className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between">
                    <div>
                      <div className="text-base font-semibold">{bill.merchant_display}</div>
                      <div className="text-xs text-slate-500">
                        Paid {formatDueDate(bill.paid_at ?? null)} • {bill.category_main ?? "Other"} / {bill.category_sub ?? "Other"}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="text-sm font-semibold">{formatAmount(bill.amount_cents)}</div>
                      {bill.statement_url ? (
                        <a href={bill.statement_url} target="_blank" rel="noreferrer" className="text-sm underline">
                          Statement
                        </a>
                      ) : null}
                      <Link href={`/bills/${bill.id}`} className="text-sm underline">View</Link>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-sm text-slate-600">No paid bills yet.</div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
