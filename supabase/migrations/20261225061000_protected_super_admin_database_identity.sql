-- Preserve the two existing verified CEO identities without embedding emails/names in runtime authorization.
create table if not exists private.protected_super_admins (user_id uuid primary key references auth.users(id) on delete restrict);
alter table private.protected_super_admins enable row level security;
revoke all on private.protected_super_admins from public, anon, authenticated, service_role;
do $$ begin
 if (select count(*) from public.profiles p join auth.users u on u.id=p.id where p.role='CEO' and p.is_active and u.email_confirmed_at is not null) <> 2 then raise exception 'Expected exactly two verified active CEO profiles'; end if;
 insert into private.protected_super_admins(user_id)
 select p.id from public.profiles p join auth.users u on u.id=p.id where p.role='CEO' and p.is_active and u.email_confirmed_at is not null on conflict do nothing;
 if (select count(*) from private.protected_super_admins)<>2 then raise exception 'Expected exactly two protected users'; end if;
end $$;
create or replace function private.is_vexora_ceo() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.protected_super_admins a join public.profiles p on p.id=a.user_id join auth.users u on u.id=a.user_id where a.user_id=(select auth.uid()) and p.is_active and p.role='CEO' and u.email_confirmed_at is not null);
$$;
-- New employees receive ADMIN profiles solely from the authorized account management flow.
create or replace function private.bootstrap_vexora_ceo_profile() returns trigger language plpgsql security definer set search_path='' as $$ begin return new; end $$;
create or replace function public.current_user_is_super_admin() returns boolean language sql stable security invoker set search_path='' as $$ select private.is_vexora_ceo(); $$;
revoke all on function public.current_user_is_super_admin() from public, anon;
grant execute on function public.current_user_is_super_admin() to authenticated;
notify pgrst,'reload schema';
