-- Houd installaties met deze oudere, ongebruikte RPC gelijk aan schone installaties.
do $$
begin
  if to_regprocedure('public.widget_release_identity(text)') is not null then
    execute 'revoke all on function public.widget_release_identity(text) from public,anon,authenticated,service_role';
  end if;
end $$;