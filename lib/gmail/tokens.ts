import "server-only";
import { getPool } from "@/lib/db/pool";
import { decryptEnvelope, encryptEnvelope } from "@/lib/security/envelope";
import { log } from "@/lib/server/logger";

const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

export async function upsertOAuthTokens(params: {
  userId: string;
  provider: string;
  accessToken: string;
  refreshToken: string | null;
  expiryTs: Date;
  scopes: string[];
}) {
  const pool = getPool();
  const accessEnc = encryptEnvelope(params.accessToken);
  const refreshEnc = params.refreshToken ? encryptEnvelope(params.refreshToken) : null;

  await pool.query(
    `insert into oauth_tokens (user_id, provider, access_token_enc, refresh_token_enc, expiry_ts, scopes, updated_at)
     values ($1, $2, $3, $4, $5, $6, now())
     on conflict (user_id, provider)
     do update set access_token_enc = excluded.access_token_enc,
                   refresh_token_enc = coalesce(excluded.refresh_token_enc, oauth_tokens.refresh_token_enc),
                   expiry_ts = excluded.expiry_ts,
                   scopes = excluded.scopes,
                   updated_at = now()`
    ,
    [params.userId, params.provider, accessEnc, refreshEnc, params.expiryTs.toISOString(), params.scopes]
  );
}

async function refreshAccessToken(refreshToken: string) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Missing Google OAuth credentials");
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
    refresh_token: refreshToken
  });

  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Failed to refresh token: ${response.status} ${errorBody}`);
  }

  const json = (await response.json()) as {
    access_token: string;
    expires_in: number;
    scope?: string;
    token_type?: string;
  };

  return {
    accessToken: json.access_token,
    expiryTs: new Date(Date.now() + json.expires_in * 1000),
    scopes: json.scope ? json.scope.split(" ") : []
  };
}

export async function getValidAccessToken(userId: string) {
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query("begin");
    const result = await client.query(
      "select * from oauth_tokens where user_id = $1 and provider = 'google' for update",
      [userId]
    );
    if (!result.rows.length) {
      throw new Error("No oauth tokens for user");
    }

    const row = result.rows[0];
    const accessToken = decryptEnvelope(row.access_token_enc as string);
    const expiryTs = row.expiry_ts ? new Date(row.expiry_ts) : null;

    if (expiryTs && expiryTs.getTime() > Date.now() + 2 * 60 * 1000) {
      await client.query("commit");
      return accessToken;
    }

    const refreshTokenEnc = row.refresh_token_enc as string | null;
    if (!refreshTokenEnc) {
      throw new Error("Missing refresh token");
    }

    const refreshToken = decryptEnvelope(refreshTokenEnc);
    const refreshed = await refreshAccessToken(refreshToken);

    await client.query(
      "update oauth_tokens set access_token_enc = $1, expiry_ts = $2, scopes = $3, updated_at = now() where id = $4",
      [encryptEnvelope(refreshed.accessToken), refreshed.expiryTs.toISOString(), refreshed.scopes, row.id]
    );

    await client.query("commit");
    return refreshed.accessToken;
  } catch (error) {
    await client.query("rollback");
    log("error", "token_refresh_failed", { userId, error: (error as Error).message });
    throw error;
  } finally {
    client.release();
  }
}
