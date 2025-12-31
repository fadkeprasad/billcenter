import Link from "next/link";

export default function HomePage() {
  return (
    <main className="px-6 py-12 md:px-16">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between">
          <div className="text-xl font-semibold tracking-tight">Billcenter</div>
          <div className="flex gap-4 text-sm">
            <Link href="/sign-in" className="underline">Sign in</Link>
            <Link href="/connect" className="rounded-full bg-ink px-4 py-2 text-sand">Connect Gmail</Link>
          </div>
        </header>

        <section className="mt-16 grid gap-10 md:grid-cols-2">
          <div className="animate-rise">
            <h1 className="font-display text-4xl font-semibold leading-tight md:text-5xl">
              Bills, sorted. Gmail connected. Reminders on time.
            </h1>
            <p className="mt-6 text-lg text-slate-700">
              Billcenter watches your inbox for statements and due dates, then builds a live dashboard so you never miss a payment.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link href="/connect" className="rounded-full bg-tide px-5 py-3 text-sm font-semibold text-white">Connect Gmail</Link>
              <Link href="/dashboard" className="rounded-full border border-ink px-5 py-3 text-sm font-semibold">View dashboard</Link>
            </div>
          </div>
          <div className="animate-rise rounded-3xl border border-ink/10 bg-white/70 p-6 shadow-xl">
            <div className="text-sm uppercase tracking-[0.2em] text-slate-500">Preview</div>
            <div className="mt-4 space-y-3">
              {[
                { merchant: "Ocean Energy", amount: "$128.44", due: "Apr 11" },
                { merchant: "Metro Water", amount: "$54.10", due: "Apr 17" },
                { merchant: "CloudCell", amount: "$89.00", due: "Apr 19" }
              ].map((bill) => (
                <div key={bill.merchant} className="flex items-center justify-between rounded-2xl border border-ink/10 bg-white px-4 py-3">
                  <div>
                    <div className="text-sm font-semibold">{bill.merchant}</div>
                    <div className="text-xs text-slate-500">Due {bill.due}</div>
                  </div>
                  <div className="text-sm font-semibold text-ink">{bill.amount}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
