import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { getPool } from "@/lib/db/pool";
import { ScanButton } from "@/components/ScanButton";

export default async function ConnectPage() {
  const user = await requireUser();
  const pool = getPool();

  const accountResult = await pool.query(
    "select email_address, status from gmail_accounts where user_id = $1",
    [user.id]
  );
  const account = accountResult.rows[0];

  const syncResult = await pool.query(
    "select last_scanned_at, initial_sync_completed from gmail_sync_state where user_id = $1",
    [user.id]
  );
  const sync = syncResult.rows[0];

  return (
    <main className="px-6 py-12 md:px-16">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-semibold">Connect Gmail</h1>
            <p className="text-sm text-slate-600">Authorize read-only access for bill detection.</p>
          </div>
          <Link href="/dashboard" className="text-sm underline">Dashboard</Link>
        </header>

        <div className="rounded-3xl border border-ink/10 bg-white/80 p-6 shadow-lg">
          {account ? (
            <div className="space-y-3">
              <div className="text-sm text-slate-600">Connected Gmail</div>
              <div className="text-xl font-semibold">{account.email_address}</div>
              <div className="text-xs text-slate-500">Status: {account.status}</div>
              <div className="text-xs text-slate-500">
                Last scan: {sync?.last_scanned_at ? new Date(sync.last_scanned_at).toLocaleString() : "Not yet"}
              </div>
              <ScanButton mode={sync?.initial_sync_completed ? "incremental" : "initial"} />
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">Connect your Gmail account to start tracking bills.</p>
              <Link href="/api/oauth/google" className="inline-flex rounded-full bg-tide px-5 py-3 text-sm font-semibold text-white">
                Connect Gmail
              </Link>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
