begin;

update public.admin_profiles
set role = 'admin',
    active = true
where role = 'super_admin';

drop policy if exists "Admins can read their own profile or authorized profiles"
  on public.admin_profiles;
drop policy if exists "Super admins can update admin profiles"
  on public.admin_profiles;
drop policy if exists "Active admins can append audit logs"
  on public.audit_logs;

drop function public.is_super_admin();
drop function public.has_admin_access();

create or replace function public.has_admin_permission(required_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_profiles p
    where p.id = (select auth.uid())
      and p.active
      and required_permission = any(p.permissions)
  );
$$;

alter table public.admin_profiles
  alter column role drop default;

alter type public.admin_role rename to admin_role_legacy;
create type public.admin_role as enum ('pending', 'admin', 'editor', 'viewer');

alter table public.admin_profiles
  alter column role type public.admin_role
  using role::text::public.admin_role;

alter table public.admin_profiles
  alter column role set default 'pending'::public.admin_role;

drop type public.admin_role_legacy;

create or replace function public.has_admin_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_profiles p
    where p.id = (select auth.uid())
      and p.active
      and p.role in ('admin', 'editor', 'viewer')
  );
$$;

create policy "Admins can read their own profile"
  on public.admin_profiles for select to authenticated
  using (id = (select auth.uid()));

create policy "Active admins can append audit logs"
  on public.audit_logs for insert to authenticated
  with check (public.has_admin_access() and actor_id = (select auth.uid()));

revoke insert, update, delete on public.admin_profiles from authenticated;
revoke all on function public.has_admin_access() from public, anon;
revoke all on function public.has_admin_permission(text) from public, anon;
revoke all on function public.write_admin_audit_log(text, text, uuid, jsonb) from public, anon;
revoke all on function public.get_admin_dashboard_snapshot(timestamptz, timestamptz) from public, anon;
grant execute on function public.has_admin_access() to authenticated;
grant execute on function public.has_admin_permission(text) to authenticated;
grant execute on function public.write_admin_audit_log(text, text, uuid, jsonb) to authenticated;
grant execute on function public.get_admin_dashboard_snapshot(timestamptz, timestamptz) to authenticated;

commit;
