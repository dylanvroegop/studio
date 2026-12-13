alter table public.widget_savings_accounts add column opening_revision uuid not null default gen_random_uuid();
alter table public.widget_savings_entries drop constraint widget_savings_entries_kind_check,
  add constraint widget_savings_entries_kind_check check (kind in ('rente','correctie','afstemming','oud_beginsaldo'));
create function public.widget_correct_opening(owner_id text,account_number text,expected_revision uuid,request_id uuid,new_cents bigint,new_time timestamptz) returns boolean
language plpgsql security invoker set search_path='' as $$
declare a public.widget_savings_accounts;
begin
  select * into a from public.widget_savings_accounts where user_id=owner_id and iban=account_number for update;
  if not found or new_time>now() or abs(new_cents)>1000000000000 then return false; end if;
  if a.opening_revision=request_id then return a.opening_at=new_time and a.opening_cents=new_cents; end if;
  if a.opening_revision<>expected_revision then return false; end if;
  insert into public.widget_savings_entries(user_id,id,iban,kind,cents,at,note)
    values(owner_id,request_id,account_number,'oud_beginsaldo',a.opening_cents,a.opening_at,'Vervangen beginsaldo');
  update public.widget_savings_accounts set opening_at=new_time,opening_cents=new_cents,opening_revision=request_id where user_id=owner_id and iban=account_number;
  return true;
end $$;
revoke all on function public.widget_correct_opening(text,text,uuid,uuid,bigint,timestamptz) from public,anon,authenticated;
grant execute on function public.widget_correct_opening(text,text,uuid,uuid,bigint,timestamptz) to service_role;
notify pgrst,'reload schema';