-- Durable secret-access requests, owner review, approval and expiring grants.
-- Apply after 202611290002_quota_concurrency.sql.
begin;

create table vault_private.access_requests (
  id uuid primary key default gen_random_uuid(),
  secret_id uuid not null references vault_private.secrets(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (length(btrim(purpose)) between 5 and 120),
  requested_ttl_minutes integer not null check (requested_ttl_minutes in (30, 60, 240, 480)),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  decided_at timestamptz,
  decision_note text not null default '' check (length(decision_note) <= 240),
  grant_expires_at timestamptz
);

create index idx_vault_access_requests_owner
  on vault_private.access_requests(secret_id, requested_at desc);
create index idx_vault_access_requests_requester
  on vault_private.access_requests(requester_id, requested_at desc);
create unique index idx_vault_access_requests_one_pending
  on vault_private.access_requests(secret_id, requester_id)
  where status = 'pending';

alter table vault_private.access_requests enable row level security;
alter table vault_private.access_requests force row level security;
revoke all on vault_private.access_requests from public, anon, authenticated;

create function public.vault_list_requestable() returns table(
  id uuid,
  name text,
  environment text,
  service text,
  has_active_grant boolean
)
language plpgsql security definer set search_path = '' as $$
begin
  if vault_private.require_access() <> 'developer' then return; end if;
  return query
    select s.id, s.name, s.environment, s.service,
           exists(select 1 from vault_private.grants g
             where g.secret_id=s.id and g.user_id=auth.uid() and g.expires_at>now())
      from vault_private.secrets s
     order by s.updated_at desc
     limit 100;
end $$;

create function public.vault_create_access_request(
  secret_id uuid,
  purpose text,
  ttl_minutes integer
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare request_id uuid;
begin
  if vault_private.require_access() <> 'developer' then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if secret_id is null or ttl_minutes is null
     or ttl_minutes not in (30, 60, 240, 480)
     or purpose is null or length(btrim(purpose)) not between 5 and 120
     or purpose ~ '[[:cntrl:]]'
     or not exists(select 1 from vault_private.secrets where id=secret_id) then
    raise exception 'Invalid access request' using errcode='42501';
  end if;
  request_id := gen_random_uuid();
  insert into vault_private.access_requests(id,secret_id,requester_id,purpose,requested_ttl_minutes)
    values(request_id,secret_id,auth.uid(),btrim(purpose),ttl_minutes);
  insert into vault_private.events(actor,event,object_id,subject)
    values(auth.uid(),'access_requested',secret_id,auth.uid());
  return request_id;
end $$;

create function public.vault_list_access_requests() returns table(
  id uuid,
  secret_id uuid,
  secret_name text,
  environment text,
  requester_id uuid,
  purpose text,
  requested_ttl_minutes integer,
  status text,
  requested_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid,
  decided_at timestamptz,
  decision_note text,
  grant_expires_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  r := vault_private.require_access();
  return query
    select a.id,a.secret_id,s.name,s.environment,a.requester_id,a.purpose,
           a.requested_ttl_minutes,a.status,a.requested_at,a.reviewed_at,
           a.reviewed_by,a.decided_at,a.decision_note,a.grant_expires_at
      from vault_private.access_requests a
      join vault_private.secrets s on s.id=a.secret_id
     where (r='team_lead' and s.owner_id=auth.uid())
        or (r='developer' and a.requester_id=auth.uid())
     order by a.requested_at desc
     limit 100;
end $$;

create function public.vault_review_access_request(request_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare owner_id uuid; requester uuid; current_status text; reviewed timestamptz;
begin
  if vault_private.require_access() <> 'team_lead' then
    raise exception 'Access denied' using errcode='42501';
  end if;
  select s.owner_id,a.requester_id,a.status,a.reviewed_at
    into owner_id,requester,current_status,reviewed
    from vault_private.access_requests a
    join vault_private.secrets s on s.id=a.secret_id
   where a.id=request_id
   for update of a;
  if not found or owner_id<>auth.uid() or current_status<>'pending' or reviewed is not null then
    raise exception 'Access denied or request changed' using errcode='42501';
  end if;
  update vault_private.access_requests
     set reviewed_at=now(), reviewed_by=auth.uid()
   where id=request_id;
  insert into vault_private.events(actor,event,object_id,subject)
    values(auth.uid(),'access_request_reviewed',request_id,requester);
end $$;

create function public.vault_decide_access_request(
  request_id uuid,
  approved boolean,
  approved_ttl_minutes integer,
  decision_note text
) returns void
language plpgsql security definer set search_path = '' as $$
declare owner_id uuid; requester uuid; current_status text; reviewed timestamptz;
  requested_ttl integer; target_secret uuid; normalized_note text;
begin
  if vault_private.require_access() <> 'team_lead' then
    raise exception 'Access denied' using errcode='42501';
  end if;
  normalized_note := coalesce(nullif(btrim(coalesce(decision_note,'')),''),'');
  if approved is null or length(normalized_note)>240 or normalized_note ~ '[[:cntrl:]]' then
    raise exception 'Invalid decision' using errcode='42501';
  end if;
  select s.owner_id,a.requester_id,a.status,a.reviewed_at,a.requested_ttl_minutes,a.secret_id
    into owner_id,requester,current_status,reviewed,requested_ttl,target_secret
    from vault_private.access_requests a
    join vault_private.secrets s on s.id=a.secret_id
   where a.id=request_id
   for update of a;
  if not found or owner_id<>auth.uid() or current_status<>'pending' or reviewed is null then
    raise exception 'Access denied, unreviewed request, or request changed' using errcode='42501';
  end if;
  if approved then
    if approved_ttl_minutes is null or approved_ttl_minutes not in (30,60,240,480)
       or approved_ttl_minutes>requested_ttl
       or not exists(select 1 from public.workspace_members where user_id=requester and active) then
      raise exception 'Invalid approval' using errcode='42501';
    end if;
    perform public.vault_grant(target_secret,requester,now()+make_interval(mins=>approved_ttl_minutes));
    update vault_private.access_requests
       set status='approved', decided_at=now(), decision_note=normalized_note,
           grant_expires_at=now()+make_interval(mins=>approved_ttl_minutes)
     where id=request_id;
    insert into vault_private.events(actor,event,object_id,subject)
      values(auth.uid(),'access_request_approved',request_id,requester);
  else
    if approved_ttl_minutes is not null then
      raise exception 'Invalid rejection' using errcode='42501';
    end if;
    update vault_private.access_requests
       set status='rejected', decided_at=now(), decision_note=normalized_note,
           grant_expires_at=null
     where id=request_id;
    insert into vault_private.events(actor,event,object_id,subject)
      values(auth.uid(),'access_request_rejected',request_id,requester);
  end if;
end $$;

create function public.vault_cancel_access_request(request_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare target_secret uuid;
begin
  if vault_private.require_access() <> 'developer' then
    raise exception 'Access denied' using errcode='42501';
  end if;
  select secret_id into target_secret from vault_private.access_requests
   where id=request_id and requester_id=auth.uid() and status='pending'
   for update;
  if not found then raise exception 'Access denied or request changed' using errcode='42501'; end if;
  update vault_private.access_requests set status='cancelled',decided_at=now() where id=request_id;
  insert into vault_private.events(actor,event,object_id,subject)
    values(auth.uid(),'access_request_cancelled',request_id,auth.uid());
end $$;

create function public.vault_list_my_grants() returns table(
  secret_id uuid,
  secret_name text,
  environment text,
  service text,
  expires_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
begin
  perform vault_private.require_access();
  return query
    select s.id,s.name,s.environment,s.service,g.expires_at
      from vault_private.grants g
      join vault_private.secrets s on s.id=g.secret_id
     where g.user_id=auth.uid() and g.expires_at>now()
     order by g.expires_at asc
     limit 100;
end $$;

revoke all on function public.vault_list_requestable(),
  public.vault_create_access_request(uuid,text,integer),
  public.vault_list_access_requests(), public.vault_review_access_request(uuid),
  public.vault_decide_access_request(uuid,boolean,integer,text),
  public.vault_cancel_access_request(uuid), public.vault_list_my_grants()
  from public, anon, authenticated;
grant execute on function public.vault_list_requestable(),
  public.vault_create_access_request(uuid,text,integer),
  public.vault_list_access_requests(), public.vault_review_access_request(uuid),
  public.vault_decide_access_request(uuid,boolean,integer,text),
  public.vault_cancel_access_request(uuid), public.vault_list_my_grants()
  to authenticated;

commit;
