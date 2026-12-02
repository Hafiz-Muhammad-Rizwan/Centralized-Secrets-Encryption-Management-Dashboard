-- Workspace directory listing and emergency session revocation.
-- Apply after 202611290003_access_requests.sql. Directory reads are limited to
-- team leads and security analysts; session revocation is analyst-only. Both
-- require the same live AAL2 session checks as every other vault entry point.
begin;

create function public.list_workspace_members() returns table(
  user_id uuid,
  email text,
  role text,
  active boolean,
  created_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  r := vault_private.require_access();
  if r not in ('team_lead','security_analyst') then
    raise exception 'Access denied' using errcode='42501';
  end if;
  return query
    select m.user_id, u.email::text, m.role, m.active, m.created_at
      from public.workspace_members m
      join auth.users u on u.id = m.user_id
     order by m.created_at asc
     limit 200;
end $$;

-- Emergency response: force every member to authenticate again. This revokes
-- observed sessions and moves each account's authentication cutoff forward;
-- it does not delete secrets, grants, requests, memberships, or audit events.
create function public.admin_revoke_all_sessions() returns integer
language plpgsql security definer set search_path = '' as $$
declare r text; revoked integer;
begin
  r := vault_private.require_access();
  if r <> 'security_analyst' then
    raise exception 'Access denied' using errcode='42501';
  end if;
  insert into vault_private.account_security(user_id, revoked_before)
    select user_id, now() from public.workspace_members
    on conflict (user_id) do update set revoked_before = excluded.revoked_before;
  update vault_private.sessions set revoked_at = now() where revoked_at is null;
  get diagnostics revoked = row_count;
  insert into vault_private.events(actor,event)
    values(auth.uid(),'workspace_sessions_revoked');
  return revoked;
end $$;

revoke all on function public.list_workspace_members(), public.admin_revoke_all_sessions()
  from public, anon, authenticated;
grant execute on function public.list_workspace_members(), public.admin_revoke_all_sessions()
  to authenticated;

commit;
