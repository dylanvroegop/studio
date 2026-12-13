-- Serverplanning voor aannemersuren en dagcontroles, onafhankelijk van n8n en lokale workers.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create schema if not exists automation_private;
revoke all on schema automation_private from public, anon, authenticated;
grant usage on schema automation_private to service_role;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'calvora_contractor_workday') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'),
      'calvora_contractor_workday', 'Ondertekent uitsluitend aannemersuren en dagcontroles voor Calvora.');
  end if;
end;
$$;

-- Privéfunctie: alleen de serverrol mag een kort geldig, doelgebonden token controleren.
create or replace function automation_private.authorize_contractor_workday(provided_token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from vault.decrypted_secrets
    cross join generate_series(0, 2) as age(minutes)
    where name = 'calvora_contractor_workday'
      and encode(extensions.hmac(
        'calvora-contractor-workday:' || (floor(extract(epoch from now()) / 60)::bigint - age.minutes)::text,
        decrypted_secret, 'sha256'), 'hex') = provided_token
  );
$$;
revoke all on function automation_private.authorize_contractor_workday(text) from public, anon, authenticated;
grant execute on function automation_private.authorize_contractor_workday(text) to service_role;

create or replace function public.authorize_contractor_workday(provided_token text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select automation_private.authorize_contractor_workday(provided_token);
$$;
revoke all on function public.authorize_contractor_workday(text) from public, anon, authenticated;
grant execute on function public.authorize_contractor_workday(text) to service_role;

-- Alleen request-ID en tijdstip; geen headers, tokens of klantgegevens opslaan.
create table if not exists automation_private.contractor_workday_dispatches (
  request_id bigint primary key,
  queued_at timestamptz not null default now()
);
alter table automation_private.contractor_workday_dispatches enable row level security;
revoke all on automation_private.contractor_workday_dispatches from public, anon, authenticated, service_role;

create or replace function public.queue_contractor_workday()
returns bigint language plpgsql security invoker set search_path = '' as $$
declare request_id bigint;
begin
  select net.http_post(
    url := 'https://app.calvora.nl/api/aannemer/monitor',
    headers := jsonb_build_object('Authorization', 'Bearer ' || encode(extensions.hmac(
      'calvora-contractor-workday:' || floor(extract(epoch from now()) / 60)::bigint::text,
      decrypted_secret, 'sha256'), 'hex')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into request_id from vault.decrypted_secrets where name = 'calvora_contractor_workday';
  if request_id is null then raise exception 'Scheduler configuration missing'; end if;
  insert into automation_private.contractor_workday_dispatches(request_id) values (request_id);
  delete from automation_private.contractor_workday_dispatches where queued_at < now() - interval '7 days';
  return request_id;
end;
$$;
revoke all on function public.queue_contractor_workday() from public, anon, authenticated, service_role;
grant execute on function public.queue_contractor_workday() to postgres;

select cron.schedule('calvora-contractor-workday', '*/5 * * * *', 'select public.queue_contractor_workday();');
