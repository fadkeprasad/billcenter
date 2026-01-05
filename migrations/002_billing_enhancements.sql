alter table bills
  add column if not exists category_main text,
  add column if not exists category_sub text,
  add column if not exists account_type text,
  add column if not exists pay_url text,
  add column if not exists statement_url text,
  add column if not exists paid_at timestamptz,
  add column if not exists paid_source_message_id text;

create index if not exists idx_bills_user_status_due on bills (user_id, status, due_date);
create index if not exists idx_bills_user_paid_at on bills (user_id, paid_at);
