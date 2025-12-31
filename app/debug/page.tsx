import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { DebugScanPanel } from "@/components/DebugScanPanel";

export default async function DebugPage() {
  await requireUser();

  return (
    <main className="px-6 py-12 md:px-16">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-semibold">Debug scan</h1>
            <p className="text-sm text-slate-600">
              See what Gmail returns and how the bill extractor interprets it. This does not store full email bodies.
            </p>
          </div>
          <Link href="/dashboard" className="text-sm underline">Back to dashboard</Link>
        </header>

        <DebugScanPanel />
      </div>
    </main>
  );
}
