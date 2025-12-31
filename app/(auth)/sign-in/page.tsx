"use client";

import { useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import Link from "next/link";

export default function SignInPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSignIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = createBrowserSupabaseClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password
    });
    setLoading(false);
    if (signInError) {
      setError(signInError.message);
      return;
    }
    window.location.href = "/dashboard";
  }

  return (
    <main className="px-6 py-12 md:px-16">
      <div className="mx-auto max-w-md rounded-3xl border border-ink/10 bg-white/80 p-8 shadow-xl">
        <h1 className="text-2xl font-semibold">Sign in</h1>
        <p className="mt-2 text-sm text-slate-600">
          Use your Billcenter account.
        </p>
        <form onSubmit={handleSignIn} className="mt-6 space-y-4">
          <label className="block text-sm">
            Email
            <input
              className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="block text-sm">
            Password
            <input
              className="mt-1 w-full rounded-xl border border-ink/10 px-3 py-2"
              type="password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error ? <div className="rounded-xl bg-red-50 p-2 text-xs text-red-600">{error}</div> : null}
          <button
            className="w-full rounded-full bg-ink px-4 py-2 text-sm font-semibold text-sand"
            type="submit"
            disabled={loading}
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>
        <div className="mt-4 text-xs text-slate-500">
          Need an account? Create one in Supabase Auth.
        </div>
        <Link href="/" className="mt-4 inline-block text-xs underline">Back to home</Link>
      </div>
    </main>
  );
}
