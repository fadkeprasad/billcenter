import "server-only";
import { getValidAccessToken } from "@/lib/gmail/tokens";
import { recordGmailUsage } from "@/lib/gmail/usage";
import { log } from "@/lib/server/logger";

const BASE_URL = "https://gmail.googleapis.com/gmail/v1/users/me";
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type QueryValue = string | number | Array<string | number>;

async function gmailRequest<T>(userId: string, path: string, options: { query?: Record<string, QueryValue>; method?: string } = {}) {
  const token = await getValidAccessToken(userId);
  const url = new URL(`${BASE_URL}${path}`);
  if (options.query) {
    Object.entries(options.query).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        value.forEach((item) => url.searchParams.append(key, String(item)));
      } else {
        url.searchParams.set(key, String(value));
      }
    });
  }

  let attempt = 0;
  const maxAttempts = 5;

  while (true) {
    const response = await fetch(url.toString(), {
      method: options.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      }
    });

    if (response.ok) {
      await recordGmailUsage(userId, 1);
      return (await response.json()) as T;
    }

    const body = await response.text();
    if (RETRYABLE_STATUS.has(response.status) && attempt < maxAttempts) {
      const backoff = Math.pow(2, attempt) * 500 + Math.random() * 250;
      log("warn", "gmail_request_retry", { userId, status: response.status, attempt, backoff });
      await sleep(backoff);
      attempt += 1;
      continue;
    }

    throw new Error(`Gmail API error ${response.status}: ${body}`);
  }
}

export async function listMessages(userId: string, query: string, pageToken?: string, maxResults = 100) {
  const queryParams: Record<string, string | number> = {
    q: query,
    maxResults
  };
  if (pageToken) {
    queryParams.pageToken = pageToken;
  }
  return gmailRequest<{ messages?: { id: string; threadId: string }[]; nextPageToken?: string; resultSizeEstimate?: number }>(
    userId,
    "/messages",
    {
      query: queryParams
    }
  );
}

export async function getMessageMetadata(userId: string, messageId: string) {
  return gmailRequest<{ id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate?: string; payload?: { headers?: { name: string; value: string }[] } }>(
    userId,
    `/messages/${messageId}`,
    {
      query: {
        format: "metadata",
        metadataHeaders: ["From", "Subject", "Date"]
      }
    }
  );
}

export async function getMessageFull(userId: string, messageId: string) {
  return gmailRequest<{ id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate?: string; payload?: unknown }>(
    userId,
    `/messages/${messageId}`,
    {
      query: {
        format: "full"
      }
    }
  );
}

export async function getProfile(userId: string) {
  return gmailRequest<{ emailAddress?: string; messagesTotal?: number; threadsTotal?: number; historyId?: string }>(
    userId,
    "/profile"
  );
}
