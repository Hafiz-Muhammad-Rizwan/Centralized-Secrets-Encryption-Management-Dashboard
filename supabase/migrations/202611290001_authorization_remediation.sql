-- Correct the authorization regression introduced by 202611080003.
-- Apply after 202611080003_module_backend.sql. This migration is fail-closed:
-- memberships, factor approvals, enrollment authorizations, sessions and grants
-- created under the defective guards must be reviewed by an administrator.
begin;

lock table public.workspace_members,
  vault_private.approved_factors,
  vault_private.bootstrap_tokens,
  vault_private.account_security,
  vault_private.sessions,
  vault_private.grants,
  vault_private.secrets,
  vault_private.events
  in access exclusive mode;

insert into vault_private.events(actor, event)
values (null, 'authorization_containment_applied');

update public.workspace_members set active = false;
delete from vault_private.approved_factors;
delete from vault_private.bootstrap_tokens;
update vault_private.sessions set revoked_at = now() where revoked_at is null;
update vault_private.grants set expires_at = now() where expires_at > now();
insert into vault_private.account_security(user_id, revoked_before)
select id, now() from auth.users
on conflict (user_id) do update set revoked_before = excluded.revoked_before;

create or replace function public.check_workspace_session() returns boolean
language plpgsql security definer set search_path = '' as $$
declare sid uuid; started timestamptz; cutoff timestamptz; expiry timestamptz;
begin
  if auth.uid() is null or vault_private.member_role() is null then return false; end if;
  sid := (auth.jwt()->>'session_id')::uuid;
  expiry := to_timestamp((auth.jwt()->>'exp')::double precision);
  select to_timestamp(min((a->>'timestamp')::double precision)) into started
    from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) a;
  if sid is null or started is null or expiry is null or expiry <= now() then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  select revoked_before into cutoff from vault_private.account_security where user_id=auth.uid();
  if cutoff is not null and started <= cutoff then return false; end if;
  if exists(select 1 from vault_private.sessions where id=sid and (user_id<>auth.uid() or revoked_at is not null)) then return false; end if;
  insert into vault_private.sessions(id,user_id,expires_at) values(sid,auth.uid(),expiry)
    on conflict(id) do update set last_seen=now(), expires_at=excluded.expires_at;
  return true;
end $$;

create or replace function public.check_mfa_approval() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and exists(select 1 from auth.mfa_factors f join vault_private.approved_factors a on a.factor_id=f.id and a.user_id=f.user_id
      where f.user_id=auth.uid() and f.status='verified')
    and not exists(select 1 from auth.mfa_factors f where f.user_id=auth.uid() and f.status='verified'
      and not exists(select 1 from vault_private.approved_factors a where a.factor_id=f.id and a.user_id=f.user_id))
$$;

create or replace function vault_private.require_access() returns text
language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  r := vault_private.member_role();
  if r is null or auth.jwt()->>'aal' is distinct from 'aal2' or not public.check_mfa_approval() or not public.check_workspace_session() then
    raise exception 'Access denied' using errcode='42501';
  end if;
  return r;
end $$;

revoke all on function public.check_workspace_session(), public.check_mfa_approval(),
  public.authorize_mfa_bootstrap(text), public.register_mfa_factor(uuid)
  from public, anon, authenticated;
revoke all on function vault_private.require_access() from public, anon, authenticated;
grant execute on function public.check_workspace_session(), public.check_mfa_approval(),
  public.authorize_mfa_bootstrap(text), public.register_mfa_factor(uuid)
  to authenticated;

commit;
