-- Apply after 202611290001_authorization_remediation.sql.
-- Serialize each owner's quota check and insert so concurrent requests cannot
-- exceed the 100-secret limit. Authorization and validation remain unchanged.
begin;

create or replace function public.vault_create(secret_id uuid, secret_name text, sealed jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if vault_private.require_access() <> 'team_lead' then raise exception 'Access denied' using errcode='42501'; end if;
  if not vault_private.valid_envelope(sealed) then raise exception 'Invalid envelope'; end if;
  perform pg_advisory_xact_lock(hashtextextended('vaultline-secret-quota:' || auth.uid()::text, 0));
  if (select count(*) from vault_private.secrets where owner_id = auth.uid()) >= 100 then raise exception 'Secret quota reached'; end if;
  insert into vault_private.secrets(id, owner_id, name, envelope) values (secret_id, auth.uid(), secret_name, sealed);
  insert into vault_private.events(actor, event, object_id) values (auth.uid(), 'secret_created', secret_id);
end $$;

create or replace function public.vault_create_module(
  secret_id uuid,
  secret_name text,
  sealed jsonb,
  p_secret_type text,
  p_environment text,
  p_service text,
  p_rotation_policy text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if vault_private.require_access() <> 'team_lead' then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if secret_id is null or not vault_private.valid_envelope(sealed) then
    raise exception 'Invalid secret';
  end if;
  if secret_name is null or btrim(secret_name) !~ '^[a-z0-9_-]{3,50}$' then
    raise exception 'Invalid name';
  end if;
  if p_secret_type is null or p_secret_type not in
     ('API Key','DB Credential','SSH Key','TLS Certificate','OAuth Token',
      'Webhook Secret','IAM Key','API Token','Password') then
    raise exception 'Invalid type';
  end if;
  if p_environment is null or p_environment not in ('PROD','STAGING','DEV') then
    raise exception 'Invalid environment';
  end if;
  if p_service is null or btrim(p_service) !~ '^[A-Za-z0-9 ._/&-]{3,100}$' then
    raise exception 'Invalid service';
  end if;
  if p_rotation_policy is null or p_rotation_policy not in ('30 Days','60 Days','90 Days','180 Days') then
    raise exception 'Invalid rotation policy';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('vaultline-secret-quota:' || auth.uid()::text, 0));
  if (select count(*) from vault_private.secrets where owner_id = auth.uid()) >= 100 then
    raise exception 'Secret quota reached';
  end if;
  insert into vault_private.secrets(
    id, owner_id, name, envelope, secret_type, environment, service, rotation_policy
  ) values (
    secret_id, auth.uid(), btrim(secret_name), sealed, p_secret_type,
    p_environment, btrim(p_service), p_rotation_policy
  );
  insert into vault_private.events(actor,event,object_id)
    values(auth.uid(),'secret_created',secret_id);
end $$;

revoke all on function public.vault_create(uuid,text,jsonb),
  public.vault_create_module(uuid,text,jsonb,text,text,text,text)
  from public,anon,authenticated;
grant execute on function public.vault_create(uuid,text,jsonb),
  public.vault_create_module(uuid,text,jsonb,text,text,text,text)
  to authenticated;
commit;
