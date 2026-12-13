alter table public.widget_savings_accounts drop constraint widget_savings_accounts_iban_check, add constraint widget_savings_identifier_check check (iban ~ '^([A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}|[0-9]{8})$');
create or replace function public.widget_internal(t public.bank_transactions) returns boolean
language sql stable security invoker set search_path='' as $$
  select exists (
    select 1 from public.widget_savings_accounts a
    where a.user_id=t.user_id and a.iban=upper(regexp_replace(coalesce(nullif(t.counterparty_iban,''), 
      case when t.amount<0 then nullif(t.raw#>>'{creditor_account,iban}','') else nullif(t.raw#>>'{debtor_account,iban}','') end,
      case when t.amount<0 then t.raw#>>'{creditor_account,other,identification}' else t.raw#>>'{debtor_account,other,identification}' end),'\s','','g'))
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
