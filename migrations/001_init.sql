-- 001_init.sql

create extension if not exists "pgcrypto";

create type bill_status as enum ('unpaid', 'paid', 'unknown');
create type job_status as enum ('pending', 'processing', 'completed', 'failed');
create type job_type as enum ('INITIAL_SYNC', 'INCREMENTAL_SYNC', 'REMINDER_DIGEST');
create type reminder_status as enum ('pending', 'sent', 'failed');

create table if not exists gmail_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  email_address text not null,
  status text not null default 'connected',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, email_address)
);

create table if not exists oauth_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  access_token_enc text not null,
  refresh_token_enc text,
  expiry_ts timestamptz,
  scopes text[] not null default '{}',
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create table if not exists gmail_sync_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_history_id text,
  last_scanned_at timestamptz,
  initial_sync_completed boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists gmail_messages_index (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  message_id text not null,
  thread_id text,
  from_email text,
  subject text,
  internal_date timestamptz,
  labels text[] not null default '{}',
  snippet_redacted text,
  created_at timestamptz not null default now(),
  unique (user_id, message_id)
);

create table if not exists bills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  merchant_norm text not null,
  merchant_display text not null,
  amount_cents integer,
  currency text not null default 'USD',
  due_date date,
  status bill_status not null default 'unknown',
  confidence numeric(4,3) not null default 0,
  source_message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, source_message_id)
);

create table if not exists merchant_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  merchant_norm text not null,
  sender_domains text[] not null default '{}',
  regex_due_date text,
  regex_amount text,
  notes text,
  updated_at timestamptz not null default now(),
  unique (user_id, merchant_norm)
);

create table if not exists reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  bill_id uuid not null references bills (id) on delete cascade,
  channel text not null,
  scheduled_for timestamptz not null,
  sent_at timestamptz,
  status reminder_status not null default 'pending',
  unique (user_id, bill_id, channel, scheduled_for)
);

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type job_type not null,
  payload jsonb not null default '{}',
  status job_status not null default 'pending',
  attempts integer not null default 0,
  run_at timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reminder_timezone text not null default 'UTC',
  reminder_time text not null default '09:00',
  reminder_days_ahead integer not null default 3,
  reminder_channel text not null default 'email',
  updated_at timestamptz not null default now()
);

create table if not exists gmail_api_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  count integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (user_id, day)
);

create index if not exists idx_gmail_accounts_user on gmail_accounts (user_id);
create index if not exists idx_oauth_tokens_user on oauth_tokens (user_id);
create index if not exists idx_gmail_messages_user on gmail_messages_index (user_id);
create index if not exists idx_bills_user_due on bills (user_id, due_date);
create index if not exists idx_merchant_rules_user on merchant_rules (user_id);
create index if not exists idx_reminders_user on reminders (user_id, scheduled_for);
create index if not exists idx_jobs_status_run on jobs (status, run_at);
create index if not exists idx_jobs_user on jobs (user_id, created_at);
create index if not exists idx_gmail_api_usage_user on gmail_api_usage (user_id, day);

create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger set_gmail_accounts_updated_at before update on gmail_accounts for each row execute function set_updated_at();
create trigger set_oauth_tokens_updated_at before update on oauth_tokens for each row execute function set_updated_at();
create trigger set_gmail_sync_state_updated_at before update on gmail_sync_state for each row execute function set_updated_at();
create trigger set_bills_updated_at before update on bills for each row execute function set_updated_at();
create trigger set_merchant_rules_updated_at before update on merchant_rules for each row execute function set_updated_at();
create trigger set_jobs_updated_at before update on jobs for each row execute function set_updated_at();
create trigger set_user_settings_updated_at before update on user_settings for each row execute function set_updated_at();
create trigger set_gmail_api_usage_updated_at before update on gmail_api_usage for each row execute function set_updated_at();

alter table gmail_accounts enable row level security;
alter table oauth_tokens enable row level security;
alter table gmail_sync_state enable row level security;
alter table gmail_messages_index enable row level security;
alter table bills enable row level security;
alter table merchant_rules enable row level security;
alter table reminders enable row level security;
alter table audit_logs enable row level security;
alter table jobs enable row level security;
alter table user_settings enable row level security;
alter table gmail_api_usage enable row level security;

create policy "gmail_accounts_select" on gmail_accounts for select using (user_id = auth.uid());
create policy "gmail_accounts_insert" on gmail_accounts for insert with check (user_id = auth.uid());
create policy "gmail_accounts_update" on gmail_accounts for update using (user_id = auth.uid());

create policy "oauth_tokens_select" on oauth_tokens for select using (user_id = auth.uid());
create policy "oauth_tokens_insert" on oauth_tokens for insert with check (user_id = auth.uid());
create policy "oauth_tokens_update" on oauth_tokens for update using (user_id = auth.uid());

create policy "gmail_sync_state_select" on gmail_sync_state for select using (user_id = auth.uid());
create policy "gmail_sync_state_insert" on gmail_sync_state for insert with check (user_id = auth.uid());
create policy "gmail_sync_state_update" on gmail_sync_state for update using (user_id = auth.uid());

create policy "gmail_messages_select" on gmail_messages_index for select using (user_id = auth.uid());
create policy "gmail_messages_insert" on gmail_messages_index for insert with check (user_id = auth.uid());
create policy "gmail_messages_update" on gmail_messages_index for update using (user_id = auth.uid());

create policy "bills_select" on bills for select using (user_id = auth.uid());
create policy "bills_insert" on bills for insert with check (user_id = auth.uid());
create policy "bills_update" on bills for update using (user_id = auth.uid());

create policy "merchant_rules_select" on merchant_rules for select using (user_id = auth.uid());
create policy "merchant_rules_insert" on merchant_rules for insert with check (user_id = auth.uid());
create policy "merchant_rules_update" on merchant_rules for update using (user_id = auth.uid());

create policy "reminders_select" on reminders for select using (user_id = auth.uid());
create policy "reminders_insert" on reminders for insert with check (user_id = auth.uid());
create policy "reminders_update" on reminders for update using (user_id = auth.uid());

create policy "audit_logs_select" on audit_logs for select using (user_id = auth.uid());
create policy "audit_logs_insert" on audit_logs for insert with check (auth.role() = 'service_role');

create policy "jobs_select" on jobs for select using (user_id = auth.uid());
create policy "jobs_insert" on jobs for insert with check (user_id = auth.uid());
create policy "jobs_update" on jobs for update using (user_id = auth.uid());

create policy "user_settings_select" on user_settings for select using (user_id = auth.uid());
create policy "user_settings_insert" on user_settings for insert with check (user_id = auth.uid());
create policy "user_settings_update" on user_settings for update using (user_id = auth.uid());

create policy "gmail_api_usage_select" on gmail_api_usage for select using (user_id = auth.uid());
create policy "gmail_api_usage_insert" on gmail_api_usage for insert with check (user_id = auth.uid());
create policy "gmail_api_usage_update" on gmail_api_usage for update using (user_id = auth.uid());
