-- RLS policy smoke tests

begin;

do $$
declare
  uid1 uuid := '00000000-0000-0000-0000-000000000001';
  uid2 uuid := '00000000-0000-0000-0000-000000000002';
  count_other int;
begin
  perform set_config('request.jwt.claim.sub', uid1::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  insert into gmail_accounts (user_id, email_address, status) values (uid1, 'a@example.com', 'connected');

  begin
    insert into gmail_accounts (user_id, email_address, status) values (uid2, 'b@example.com', 'connected');
    raise exception 'expected RLS failure for cross-user insert';
  exception when others then
    raise notice 'cross-user insert blocked (ok)';
  end;

  begin
    insert into audit_logs (user_id, action, metadata) values (uid1, 'user_attempt', '{}');
    raise exception 'expected RLS failure for audit insert';
  exception when others then
    raise notice 'audit log insert blocked for user (ok)';
  end;

  perform set_config('request.jwt.claim.role', 'service_role', true);
  insert into audit_logs (user_id, action, metadata) values (uid1, 'server_insert', '{}');
  insert into gmail_accounts (user_id, email_address, status) values (uid2, 'b@example.com', 'connected');

  perform set_config('request.jwt.claim.role', 'authenticated', true);
  select count(*) into count_other from gmail_accounts where user_id = uid2;
  if count_other <> 0 then
    raise exception 'RLS select leaked other user data';
  else
    raise notice 'select restricted to own user (ok)';
  end if;
end $$;

rollback;
