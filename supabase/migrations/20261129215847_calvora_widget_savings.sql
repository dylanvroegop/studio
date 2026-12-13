-- De server bepaalt de bankgebruiker via de geverifieerde Firebase-identiteit.
create table public.widget_savings_accounts (
  user_id text not null,
  iban text not null check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$'),
  name text not null check (length(name) between 1 and 80),
  opening_cents bigint not null,
  opening_at timestamptz not null,
  archived boolean not null default false,
  primary key (user_id, iban)
);
create table public.widget_savings_entries (
  user_id text not null, id uuid not null, iban text not null,
  kind text not null check (kind in ('rente','correctie','afstemming')),
  cents bigint not null, at timestamptz not null, note text not null default '',
  primary key (user_id,id),
  foreign key (user_id,iban) references public.widget_savings_accounts
);
create index widget_entries_by_account on public.widget_savings_entries(user_id, iban, at);
create table public.widget_transfer_reviews (
  user_id text not null, source_iban text not null, source_ref text not null,
  iban text, anchor text not null, include boolean not null,
  primary key(user_id,source_iban,source_ref),
  foreign key (user_id,iban) references public.widget_savings_accounts
);
alter table public.widget_savings_accounts enable row level security;
alter table public.widget_savings_entries enable row level security;
alter table public.widget_transfer_reviews enable row level security;
revoke all on public.widget_savings_accounts, public.widget_savings_entries, public.widget_transfer_reviews from public, anon, authenticated;
grant select,insert,update on public.widget_savings_accounts, public.widget_transfer_reviews to service_role;
grant select,insert on public.widget_savings_entries to service_role;

-- PostgREST computed field: uitsluitend bij het lezen van het bankboek.
create function public.widget_internal(t public.bank_transactions) returns boolean
language sql stable security invoker set search_path='' as $$
  select exists (
    select 1 from public.widget_savings_accounts a
    where a.user_id=t.user_id and a.iban=upper(regexp_replace(coalesce(nullif(t.counterparty_iban,''), 
      case when t.amount<0 then t.raw#>>'{creditor_account,iban}' else t.raw#>>'{debtor_account,iban}' end),'\s','','g'))
  ) or exists (
    select 1 from public.widget_transfer_reviews r join public.bank_accounts b on b.id=t.bank_account_id
    where r.user_id=t.user_id and r.source_iban=b.iban and r.iban is not null and
      r.source_ref=coalesce('entry:'||nullif(t.raw->>'entry_reference',''),'tx:'||nullif(t.raw->>'transaction_id',''),'row:'||t.id::text)
  ) or exists (
    select 1 from public.bank_accounts other join public.bank_connections c on c.id=other.connection_id
    where c.user_id::text=t.user_id and other.iban is not null and other.iban=t.counterparty_iban
  )
$$;
revoke all on function public.widget_internal(public.bank_transactions) from public,anon,authenticated;
grant execute on function public.widget_internal(public.bank_transactions) to service_role;
notify pgrst, 'reload schema';
