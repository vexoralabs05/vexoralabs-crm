-- Protected owners opt in through the Auth enrollment flow. Once a factor is
-- verified, existing/renewed AAL1 access tokens cannot access any CRM data.
-- Unenrolled owners intentionally retain access to Settings to enable MFA.
-- The Auth API is independent of this CRM helper, allowing enrollment,
-- challenge and verification before profiles/CRM queries are permitted.
create or replace function private.crm_session_active()
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists (
   select 1 from auth.sessions s join auth.users u on u.id=s.user_id
   where s.user_id=(select auth.uid())
     and s.id=case when (auth.jwt()->>'session_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       then (auth.jwt()->>'session_id')::uuid else null end
     and u.email_confirmed_at is not null
     and (s.not_after is null or s.not_after>now())
     and (u.banned_until is null or u.banned_until<=now())
     and (
       not exists(select 1 from private.protected_super_admins o where o.user_id=s.user_id)
       or not exists(select 1 from auth.mfa_factors f where f.user_id=s.user_id and f.status='verified')
       or ((auth.jwt()->>'aal')='aal2' and s.aal='aal2')
     )
 );
$$;
revoke all on function private.crm_session_active() from public, anon;
grant execute on function private.crm_session_active() to authenticated;
comment on function private.crm_session_active() is 'Live confirmed non-banned Auth session; protected owners with a verified MFA factor require both signed AAL2 claim and AAL2 session. Unenrolled owners can access Settings to enroll.';
