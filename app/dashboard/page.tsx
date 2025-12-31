import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { getPool } from "@/lib/db/pool";
import { ScanButton } from "@/components/ScanButton";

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

export default async function DashboardPage({
  searchParams
}: {
  searchParams: { range?: string; status?: string; merchant?: string };
}) {
  const user = await requireUser();
  const pool = getPool();

  const range = ["7", "14", "30"].includes(searchParams.range ?? "") ? searchParams.range ?? "30" : "30";
  const status = ["paid", "unpaid", "unknown"].includes(searchParams.status ?? "") ? searchParams.status : undefined;
  const merchant = searchParams.merchant?.trim().toLowerCase();

  const filters: string[] = ["user_id = $1", "due_date is not null", "due_date >= current_date", "due_date <= current_date + ($2 * interval '1 day')"];
  const values: Array<string | number> = [user.id, Number(range)];
  let idx = values.length + 1;

  if (status) {
    filters.push(`status = $${idx}`);
    values.push(status);
    idx += 1;
  }
  if (merchant) {
    filters.push(`merchant_norm like $${idx}`);
    values.push(`%${merchant}%`);
    idx += 1;
  }

  const billsResult = await pool.query(
    `select id, merchant_display, amount_cents, due_date, status, confidence
     from bills
     where ${filters.join(" and ")}
     order by due_date asc
     limit 200`,
    values
  );

  const syncResult = await pool.query(
    "select last_scanned_at, initial_sync_completed from gmail_sync_state where user_id = $1",
    [user.id]
  );
  const jobResult = await pool.query(
    "select type, status, created_at from jobs where user_id = $1 order by created_at desc limit 1",
    [user.id]
  );

  return (
    <main className="px-6 py-12 md:px-16">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-3xl font-semibold">Dashboard</h1>
            <p className="text-sm text-slate-600">Upcoming bills and scan status.</p>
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

        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Filters</div>
            {[
              { label: "7 days", value: "7" },
              { label: "14 days", value: "14" },
              { label: "30 days", value: "30" }
            ].map((option) => (
              <Link key={option.value} href={`/dashboard?range=${option.value}`} className="text-sm underline">
                {option.label}
              </Link>
            ))}
            <div className="text-xs text-slate-500">Status:</div>
            {["unpaid", "paid", "unknown"].map((value) => (
              <Link key={value} href={`/dashboard?range=${range}&status=${value}`} className="text-sm underline">
                {value}
              </Link>
            ))}
            <form action="/dashboard" method="get" className="flex items-center gap-2">
              <input type="hidden" name="range" value={range} />
              {status ? <input type="hidden" name="status" value={status} /> : null}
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
                      <div className="text-xs text-slate-500">Due {formatDueDate(bill.due_date)}</div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-sm font-semibold">{formatAmount(bill.amount_cents)}</div>
                      <div className="text-xs text-slate-500">{bill.status}</div>
                      <div className="text-xs text-slate-500">{Math.round((bill.confidence ?? 0) * 100)}% confident</div>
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
      </div>
    </main>
  );
}



