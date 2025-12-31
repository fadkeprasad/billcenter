import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getUser } from "@/lib/server/auth";
import { requireEnv } from "@/lib/server/env";
import { getPool } from "@/lib/db/pool";
import { upsertOAuthTokens } from "@/lib/gmail/tokens";
import { getQueueAdapter } from "@/lib/queue";
import { recordAuditLog } from "@/lib/audit/log";

const querySchema = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional()
});

export async function GET(request: NextRequest) {
  const user = await getUser();
  if (!user) {
    return NextResponse.redirect(new URL("/sign-in", requireEnv("APP_BASE_URL")));
  }

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    code: searchParams.get("code") ?? undefined,
    state: searchParams.get("state") ?? undefined,
    error: searchParams.get("error") ?? undefined
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid callback params" }, { status: 400 });
  }

  if (parsed.data.error) {
    return NextResponse.json({ error: parsed.data.error }, { status: 400 });
  }

  if (!parsed.data.code || !parsed.data.state) {
    return NextResponse.json({ error: "Missing OAuth code" }, { status: 400 });
  }

  const cookieStore = cookies();
  const storedState = cookieStore.get("google_oauth_state")?.value;
  const codeVerifier = cookieStore.get("google_code_verifier")?.value;

  if (!storedState || !codeVerifier || storedState !== parsed.data.state) {
    return NextResponse.json({ error: "Invalid OAuth state" }, { status: 400 });
  }

  const clientId = requireEnv("GOOGLE_CLIENT_ID");
  const clientSecret = requireEnv("GOOGLE_CLIENT_SECRET");
  const redirectUri = requireEnv("GOOGLE_OAUTH_REDIRECT_URI");

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code: parsed.data.code ?? "",
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
    code_verifier: codeVerifier
  });

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });

  if (!tokenResponse.ok) {
    const errorBody = await tokenResponse.text();
    return NextResponse.json({ error: errorBody }, { status: 400 });
  }

  const tokenJson = (await tokenResponse.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
    token_type?: string;
  };

  if (!tokenJson.refresh_token) {
    return NextResponse.json({ error: "Missing refresh token. Re-consent required." }, { status: 400 });
  }

  const profileResponse = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` }
  });

  if (!profileResponse.ok) {
    const errorBody = await profileResponse.text();
    return NextResponse.json({ error: errorBody }, { status: 400 });
  }

  const profile = (await profileResponse.json()) as { emailAddress?: string; historyId?: string };

  const expiryTs = new Date(Date.now() + tokenJson.expires_in * 1000);
  const scopes = tokenJson.scope ? tokenJson.scope.split(" ") : [];

  await upsertOAuthTokens({
    userId: user.id,
    provider: "google",
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    expiryTs,
    scopes
  });

  const pool = getPool();
  await pool.query(
    `insert into gmail_accounts (user_id, email_address, status, created_at, updated_at)
     values ($1, $2, 'connected', now(), now())
     on conflict (user_id, email_address)
     do update set status = 'connected', updated_at = now()`
    ,
    [user.id, profile.emailAddress ?? user.email]
  );

  await pool.query(
    `insert into gmail_sync_state (user_id, last_history_id, last_scanned_at, initial_sync_completed, updated_at)
     values ($1, $2, null, false, now())
     on conflict (user_id)
     do update set last_history_id = coalesce($2, gmail_sync_state.last_history_id), updated_at = now()`
    ,
    [user.id, profile.historyId ?? null]
  );

  await pool.query(
    `insert into user_settings (user_id, reminder_timezone, reminder_time, reminder_days_ahead, updated_at)
     values ($1, 'UTC', '09:00', 3, now())
     on conflict (user_id)
     do nothing`,
    [user.id]
  );

  const queue = getQueueAdapter();
  await queue.enqueue({ userId: user.id, type: "INITIAL_SYNC" });
  await recordAuditLog(user.id, "gmail_connected", { email: profile.emailAddress ?? user.email });

  const response = NextResponse.redirect(new URL("/dashboard?connected=1", requireEnv("APP_BASE_URL")));
  response.cookies.delete("google_oauth_state");
  response.cookies.delete("google_code_verifier");
  return response;
}
