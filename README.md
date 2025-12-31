# Billcenter

Track bills automatically from Gmail, with secure Gmail read-only access, job-based scanning, and a clean dashboard.

## Stack
- Next.js (App Router) + TypeScript
- Supabase Auth + Postgres (RLS on every table)
- Postgres-backed job queue + worker
- Gmail API (readonly scope)

## Setup

1) Install dependencies
```bash
npm install
```

2) Configure env vars
```bash
cp .env.example .env.local
```

Generate an encryption key (base64, 32 bytes):
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

3) Database migrations
Run the SQL in `migrations/001_init.sql` against your Supabase database.

4) Supabase Auth
Create a user in Supabase Auth (email/password) for local testing.

5) Google OAuth
Create OAuth credentials in Google Cloud Console and set:
- Authorized redirect URI: `http://localhost:3000/api/oauth/google/callback`
- Scopes: `https://www.googleapis.com/auth/gmail.readonly` and `https://www.googleapis.com/auth/userinfo.email`

## Development
Start the web app:
```bash
npm run dev
```

Start the worker in a separate terminal:
```bash
npm run worker
```

Run tests:
```bash
npm run test
```

## RLS policy verification
Run the RLS smoke tests (adjust connection string as needed):
```bash
psql "$DATABASE_URL" -f scripts/rls-test.sql
```

## Seed data
Seed sample bills for an existing user:
```bash
SEED_USER_ID=... npm run seed
```

## Notes
- OAuth tokens are encrypted at rest using envelope encryption (`TOKEN_ENCRYPTION_KEY`).
- All Gmail access and parsing runs server-side in the worker.
- `app/api/jobs/enqueue-reminder-digest` is designed for cron-based scheduling (use `CRON_SECRET`).
