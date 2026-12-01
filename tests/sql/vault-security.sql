-- Isolated PostgreSQL regression suite: simulated, trusted PostgREST JWT claims.
-- Never run in a live project. Fixture users contain no credentials.
create function public.test_assert(ok boolean, label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Assertion failed: %',label; end if; end $$;
create function public.test_denied(statement text) returns void language plpgsql as $$
begin
  begin execute statement; exception when insufficient_privilege or raise_exception or unique_violation then return; end;
  raise exception 'Expected denial: %',statement;
end $$;
create function public.test_login(uid uuid, aal text, sid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',uid,'aal',aal,'session_id',sid,
    'exp',extract(epoch from now()+interval '1 hour')::bigint,
    'amr',jsonb_build_array(jsonb_build_object('method','password','timestamp',extract(epoch from now())::bigint)))::text,false);
end $$;
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('00000000-0000-0000-0000-000000000003'),('00000000-0000-0000-0000-000000000004'),('00000000-0000-0000-0000-000000000005');
insert into auth.mfa_factors
  select ('30000000-0000-0000-0000-00000000000' || n)::uuid, ('00000000-0000-0000-0000-00000000000' || n)::uuid,'verified','totp' from generate_series(1,5) n;
insert into vault_private.approved_factors select user_id,id from auth.mfa_factors;
insert into public.workspace_members(user_id,role) values
 ('00000000-0000-0000-0000-000000000001','team_lead'),('00000000-0000-0000-0000-000000000002','team_lead'),
 ('00000000-0000-0000-0000-000000000003','developer'),('00000000-0000-0000-0000-000000000004','security_analyst');
insert into vault_private.bootstrap_tokens(user_id,token_hash,expires_at) values
 ('00000000-0000-0000-0000-000000000001',encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex'),now()+interval '30 minutes');
insert into auth.mfa_factors values('30000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','unverified','totp');
set role anon;
select public.test_denied('select public.vault_list()');
reset role;
set role authenticated;
select public.test_login('00000000-0000-0000-0000-000000000001','aal1','10000000-0000-0000-0000-000000000001');
select public.test_assert(not public.authorize_mfa_bootstrap(repeat('b',64)),'wrong bootstrap token rejected');
select public.test_assert(public.authorize_mfa_bootstrap(repeat('a',64)),'bootstrap token accepted once');
select public.test_assert(not public.authorize_mfa_bootstrap(repeat('a',64)),'bootstrap replay rejected');
select public.test_assert(public.register_mfa_factor('30000000-0000-0000-0000-000000000010'),'authorized factor registration');
select public.test_assert(not public.register_mfa_factor('30000000-0000-0000-0000-000000000010'),'registration authorization single use');
select public.test_denied('select public.vault_list()');
select public.test_denied('select * from vault_private.secrets');
select public.test_denied('update public.workspace_members set role=''security_analyst''');
select public.test_login('00000000-0000-0000-0000-000000000001','aal2','10000000-0000-0000-0000-000000000001');
select set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{session_id}','null')::text,false);
select public.test_assert(not public.check_workspace_session(),'missing session id rejected');
select public.test_denied('select public.vault_list_modules()');
select set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{amr}','[]')::text,false);
select public.test_assert(not public.check_workspace_session(),'missing authentication time rejected');
select public.test_login('00000000-0000-0000-0000-000000000005','aal2','10000000-0000-0000-0000-000000000005');
select public.test_denied('select public.vault_list_modules()');
select public.test_assert(not exists(select 1 from public.workspace_members where user_id='00000000-0000-0000-0000-000000000005'),'missing membership is not auto-created');
select public.test_login('00000000-0000-0000-0000-000000000001','aal2','10000000-0000-0000-0000-000000000001');
select public.vault_create('20000000-0000-0000-0000-000000000001','test record','{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}'::jsonb);
select public.test_assert((select count(*)=1 from public.vault_list()),'owner list');
-- Activity 6 Task 2: module metadata insert/list/rotate functions.
select public.vault_create_module('20000000-0000-0000-0000-000000000003','module-record','{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}'::jsonb,'API Key','STAGING','Billing & Payments','60 Days');
select public.test_assert((select count(*)=1 from public.vault_list_modules() where id='20000000-0000-0000-0000-000000000003'),'module record listed');
select public.test_assert((select environment='STAGING' and secret_type='API Key' and service='Billing & Payments' and rotation_policy='60 Days' and access_count=0 from public.vault_list_modules() where id='20000000-0000-0000-0000-000000000003'),'module metadata persisted');
select public.vault_rotate_module('20000000-0000-0000-0000-000000000003',1,'{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}'::jsonb);
select public.test_assert((select version=2 from public.vault_list_modules() where id='20000000-0000-0000-0000-000000000003'),'module rotation increments version');
select public.test_denied('select public.vault_rotate_module(''20000000-0000-0000-0000-000000000003'',1,''{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}''::jsonb)');
select public.test_denied('select public.vault_create_module(''20000000-0000-0000-0000-000000000004'',''module-invalid'',''{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}''::jsonb,''API Key'',''QA'',''Billing Service'',''30 Days'')');
select public.test_denied('select public.vault_create(''20000000-0000-0000-0000-000000000099'',''invalid'',''{"v":1,"plaintext":"not allowed"}''::jsonb)');
-- Quota checks in both creation paths must share a per-owner transaction lock.
reset role;
select public.test_assert(pg_get_functiondef('public.vault_create(uuid,text,jsonb)'::regprocedure) like '%pg_advisory_xact_lock%','legacy creation serializes quota check');
select public.test_assert(pg_get_functiondef('public.vault_create_module(uuid,text,jsonb,text,text,text,text)'::regprocedure) like '%pg_advisory_xact_lock%','module creation serializes quota check');
insert into vault_private.secrets(id,owner_id,name,envelope)
  select ('40000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
         '00000000-0000-0000-0000-000000000001','quota-fill-' || n,
         '{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}'::jsonb
    from generate_series(1,97) n;
set role authenticated;
select public.test_assert((select count(*)=99 from public.vault_list()),'quota fixture reaches ninety-nine records');
select public.vault_create('40000000-0000-0000-0000-000000000100','quota-boundary','{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}'::jsonb);
select public.test_denied('select public.vault_create(''40000000-0000-0000-0000-000000000101'',''quota-overflow'',''{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}''::jsonb)');
select public.test_denied('select public.vault_create_module(''40000000-0000-0000-0000-000000000102'',''quota-overflow'',''{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}''::jsonb,''API Key'',''DEV'',''Billing Service'',''30 Days'')');
reset role;
delete from vault_private.secrets where id between '40000000-0000-0000-0000-000000000001'::uuid and '40000000-0000-0000-0000-000000000102'::uuid;
delete from vault_private.events where object_id between '40000000-0000-0000-0000-000000000001'::uuid and '40000000-0000-0000-0000-000000000102'::uuid;
set role authenticated;
select public.test_assert(public.vault_read('20000000-0000-0000-0000-000000000001')->>'owner_id'='00000000-0000-0000-0000-000000000001','owner read');
select public.vault_replace('20000000-0000-0000-0000-000000000001',1,'{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}'::jsonb);
select public.test_denied('select public.vault_replace(''20000000-0000-0000-0000-000000000001'',1,''{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}''::jsonb)');
select public.test_login('00000000-0000-0000-0000-000000000002','aal2','10000000-0000-0000-0000-000000000002');
select public.test_assert((select count(*)=0 from public.vault_list()),'other lead cannot list');
select public.test_assert((select count(*)=0 from public.vault_list_modules()),'other lead cannot list modules');
select public.test_denied('select public.vault_rotate_module(''20000000-0000-0000-0000-000000000003'',2,''{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}''::jsonb)');
select public.test_denied('select public.vault_read(''20000000-0000-0000-0000-000000000001'')');
select public.test_denied('select public.vault_delete(''20000000-0000-0000-0000-000000000001'')');
select public.test_denied('select public.vault_replace(''20000000-0000-0000-0000-000000000001'',2,''{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}''::jsonb)');
select public.test_denied('select public.vault_grant(''20000000-0000-0000-0000-000000000001'',''00000000-0000-0000-0000-000000000002'',now()+interval ''1 hour'')');
select public.test_login('00000000-0000-0000-0000-000000000001','aal2','10000000-0000-0000-0000-000000000001');
select public.vault_grant('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003',now()+interval '1 hour');
select public.test_login('00000000-0000-0000-0000-000000000003','aal2','10000000-0000-0000-0000-000000000003');
select public.test_assert((select count(*)=1 from public.vault_list()),'grantee list');
select public.test_assert(public.vault_read('20000000-0000-0000-0000-000000000001') is not null,'grantee read');
select public.test_denied('select public.vault_create(''20000000-0000-0000-0000-000000000002'',''forbidden'',''{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}''::jsonb)');
select public.test_denied('select public.vault_create_module(''20000000-0000-0000-0000-000000000005'',''module-forbidden'',''{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}''::jsonb,''API Key'',''DEV'',''Billing Service'',''30 Days'')');

-- Durable access-request workflow: structure, role boundaries, review prerequisite,
-- bounded approval TTL, grant issuance/expiry, rejection, cancellation and rollback.
reset role;
select public.test_assert((select relrowsecurity and relforcerowsecurity from pg_class where oid='vault_private.access_requests'::regclass),'access requests use forced RLS');
select public.test_assert(not exists(select 1 from pg_policies where schemaname='vault_private' and tablename='access_requests'),'access requests expose no permissive RLS policies');
select public.test_assert(not has_table_privilege('authenticated','vault_private.access_requests','SELECT'),'access request table is not directly readable');
reset role;
set role anon;
select public.test_denied('select public.vault_list_requestable()');
reset role;
set role authenticated;
select public.test_login('00000000-0000-0000-0000-000000000003','aal2','10000000-0000-0000-0000-000000000003');
select public.test_assert((select count(*)=2 from public.vault_list_requestable()),'developer sees ciphertext-free requestable metadata');
select public.test_assert((select has_active_grant from public.vault_list_requestable() where id='20000000-0000-0000-0000-000000000001'),'requestable metadata marks an active grant');
select public.test_assert(not (select has_active_grant from public.vault_list_requestable() where id='20000000-0000-0000-0000-000000000003'),'requestable metadata marks an ungranted secret');
select public.vault_create_access_request('20000000-0000-0000-0000-000000000003','PLAT-1842 debug webhook',60) as approve_request \gset
select public.test_assert((select count(*)=1 from public.vault_list_access_requests() where id=:'approve_request' and status='pending'),'developer request is durable');
select public.test_denied('select public.vault_create_access_request(''20000000-0000-0000-0000-000000000003'',''duplicate pending request'',60)');
select public.test_denied('select public.vault_create_access_request(''20000000-0000-0000-0000-000000000003'',''tiny'',60)');
select public.test_denied('select public.vault_create_access_request(''20000000-0000-0000-0000-000000000003'',''valid purpose'',15)');
select public.test_denied(format('select public.vault_review_access_request(%L)', :'approve_request'));
select public.test_denied(format('select public.vault_decide_access_request(%L,true,60,''note'')', :'approve_request'));

select public.test_login('00000000-0000-0000-0000-000000000004','aal2','10000000-0000-0000-0000-000000000004');
select public.test_assert((select count(*)=0 from public.vault_list_requestable()),'analyst has no requestable metadata');
select public.test_assert((select count(*)=0 from public.vault_list_access_requests()),'analyst has no implicit request history');
select public.test_denied('select public.vault_create_access_request(''20000000-0000-0000-0000-000000000003'',''analyst forbidden request'',60)');
select public.test_denied(format('select public.vault_review_access_request(%L)', :'approve_request'));
select public.test_denied(format('select public.vault_decide_access_request(%L,false,null,''note'')', :'approve_request'));

select public.test_login('00000000-0000-0000-0000-000000000002','aal2','10000000-0000-0000-0000-000000000002');
select public.test_assert((select count(*)=0 from public.vault_list_access_requests()),'foreign owner cannot list requests');
select public.test_denied(format('select public.vault_review_access_request(%L)', :'approve_request'));
select public.test_denied(format('select public.vault_decide_access_request(%L,true,60,''note'')', :'approve_request'));

select public.test_login('00000000-0000-0000-0000-000000000001','aal2','10000000-0000-0000-0000-000000000001');
select public.test_assert((select count(*)=1 from public.vault_list_access_requests()),'owner sees owned request');
select public.test_denied(format('select public.vault_decide_access_request(%L,true,60,''unreviewed'')', :'approve_request'));
select public.vault_review_access_request(:'approve_request');
select public.test_assert((select reviewed_at is not null and reviewed_by='00000000-0000-0000-0000-000000000001' from public.vault_list_access_requests() where id=:'approve_request'),'owner review is durable');
reset role;
select public.test_assert(exists(select 1 from vault_private.events where object_id=:'approve_request' and event='access_request_reviewed'),'review writes an audit event');
set role authenticated;
select public.test_denied(format('select public.vault_review_access_request(%L)', :'approve_request'));
select public.test_denied(format('select public.vault_decide_access_request(%L,true,240,''too long'')', :'approve_request'));
select public.vault_decide_access_request(:'approve_request',true,30,'Approved for incident triage');
reset role;
select public.test_assert((select status='approved' and grant_expires_at>now() and grant_expires_at<=now()+interval '31 minutes' from vault_private.access_requests where id=:'approve_request'),'approval persists bounded grant expiry');
select public.test_assert(exists(select 1 from vault_private.grants where secret_id='20000000-0000-0000-0000-000000000003' and user_id='00000000-0000-0000-0000-000000000003' and expires_at>now()),'approval issues an active grant');
select public.test_assert(exists(select 1 from vault_private.events where object_id=:'approve_request' and event='access_request_approved'),'approval writes an audit event');
set role authenticated;
select public.test_denied(format('select public.vault_decide_access_request(%L,true,30,''repeat'')', :'approve_request'));

select public.test_login('00000000-0000-0000-0000-000000000003','aal2','10000000-0000-0000-0000-000000000003');
select public.test_assert((select count(*)=1 from public.vault_list_my_grants() where secret_id='20000000-0000-0000-0000-000000000003'),'developer sees issued active grant');
select public.test_assert(public.vault_read('20000000-0000-0000-0000-000000000003') is not null,'issued grant authorizes read');
reset role;
update vault_private.grants set expires_at=now()-interval '1 minute'
 where secret_id='20000000-0000-0000-0000-000000000003' and user_id='00000000-0000-0000-0000-000000000003';
set role authenticated;
select public.test_assert((select count(*)=0 from public.vault_list_my_grants() where secret_id='20000000-0000-0000-0000-000000000003'),'expired grant disappears from active leases');
select public.test_denied('select public.vault_read(''20000000-0000-0000-0000-000000000003'')');

select public.vault_create_access_request('20000000-0000-0000-0000-000000000003','PLAT-1843 rejection case',30) as reject_request \gset
select public.test_login('00000000-0000-0000-0000-000000000001','aal2','10000000-0000-0000-0000-000000000001');
select public.vault_review_access_request(:'reject_request');
select public.test_denied(format('select public.vault_decide_access_request(%L,false,30,''invalid rejection ttl'')', :'reject_request'));
select public.vault_decide_access_request(:'reject_request',false,null,'Access is not required');
select public.test_assert((select status='rejected' and grant_expires_at is null and decision_note='Access is not required' from public.vault_list_access_requests() where id=:'reject_request'),'rejection persists without a grant');
reset role;
select public.test_assert(exists(select 1 from vault_private.events where object_id=:'reject_request' and event='access_request_rejected'),'rejection writes an audit event');
set role authenticated;

select public.test_login('00000000-0000-0000-0000-000000000003','aal2','10000000-0000-0000-0000-000000000003');
select public.vault_create_access_request('20000000-0000-0000-0000-000000000003','PLAT-1844 cancellation case',240) as cancel_request \gset
select public.vault_cancel_access_request(:'cancel_request');
select public.test_assert((select status='cancelled' from public.vault_list_access_requests() where id=:'cancel_request'),'requester can cancel a pending request');
reset role;
select public.test_assert(exists(select 1 from vault_private.events where object_id=:'cancel_request' and event='access_request_cancelled'),'cancellation writes an audit event');
set role authenticated;
select public.test_denied(format('select public.vault_cancel_access_request(%L)', :'cancel_request'));
select public.test_login('00000000-0000-0000-0000-000000000001','aal2','10000000-0000-0000-0000-000000000001');
select public.test_denied(format('select public.vault_review_access_request(%L)', :'cancel_request'));

select public.test_login('00000000-0000-0000-0000-000000000003','aal2','10000000-0000-0000-0000-000000000003');
select public.vault_create_access_request('20000000-0000-0000-0000-000000000003','PLAT-1845 audit rollback',60) as rollback_request \gset
select public.test_login('00000000-0000-0000-0000-000000000001','aal2','10000000-0000-0000-0000-000000000001');
select public.vault_review_access_request(:'rollback_request');
reset role;
create function vault_private.test_access_audit_failure() returns trigger language plpgsql as $$
begin
  if NEW.event in ('access_requested','access_request_approved') then
    raise exception 'test access audit unavailable';
  end if;
  return NEW;
end $$;
create trigger test_access_audit_failure before insert on vault_private.events
  for each row execute function vault_private.test_access_audit_failure();
set role authenticated;
select public.test_login('00000000-0000-0000-0000-000000000003','aal2','10000000-0000-0000-0000-000000000003');
select public.test_denied('select public.vault_create_access_request(''20000000-0000-0000-0000-000000000003'',''PLAT-1846 audit create rollback'',60)');
reset role;
select public.test_assert(not exists(select 1 from vault_private.access_requests where purpose='PLAT-1846 audit create rollback'),'request audit failure rolls back insertion');
set role authenticated;
select public.test_login('00000000-0000-0000-0000-000000000001','aal2','10000000-0000-0000-0000-000000000001');
select public.test_denied(format('select public.vault_decide_access_request(%L,true,30,''audit rollback'')', :'rollback_request'));
reset role;
select public.test_assert((select status='pending' and grant_expires_at is null from vault_private.access_requests where id=:'rollback_request'),'approval audit failure rolls back request decision');
select public.test_assert(not exists(select 1 from vault_private.grants where secret_id='20000000-0000-0000-0000-000000000003' and user_id='00000000-0000-0000-0000-000000000003' and expires_at>now()),'approval audit failure rolls back issued grant');
drop trigger test_access_audit_failure on vault_private.events;
set role authenticated;
select public.test_login('00000000-0000-0000-0000-000000000003','aal2','10000000-0000-0000-0000-000000000003');
select public.vault_cancel_access_request(:'rollback_request');
reset role;
update vault_private.grants set expires_at=now()-interval '1 minute';
set role authenticated;
select public.test_denied('select public.vault_read(''20000000-0000-0000-0000-000000000001'')');
reset role;
update public.workspace_members set active=false where user_id='00000000-0000-0000-0000-000000000003';
set role authenticated;
select public.test_denied('select public.vault_list()');
select public.test_assert((select active=false from public.workspace_members where user_id='00000000-0000-0000-0000-000000000003'),'inactive membership is not reactivated');
select public.test_login('00000000-0000-0000-0000-000000000001','aal2','10000000-0000-0000-0000-000000000001');
select public.test_assert((select count(*)=1 from public.workspace_sessions()),'own session inventory');
select public.revoke_workspace_sessions();
select public.test_assert(not public.check_workspace_session(),'revoked session denied immediately');
select public.test_denied('select public.vault_list()');
-- A copied token with a previously unseen session ID must also be rejected.
select set_config('request.jwt.claims',jsonb_set(jsonb_set(auth.jwt(),'{session_id}','"10000000-0000-0000-0000-000000000099"'),'{amr}',jsonb_build_array(jsonb_build_object('method','password','timestamp',extract(epoch from now()-interval '10 minutes')::bigint)))::text,false);
select public.test_assert(not public.check_workspace_session(),'unseen stale session denied');
select public.test_login('00000000-0000-0000-0000-000000000004','aal2','10000000-0000-0000-0000-000000000004');
select public.test_assert((select count(*)>0 from public.vault_events()),'analyst sees real events');
select public.test_assert((select count(*)=0 from public.vault_list()),'analyst has no implicit secret access');
select public.test_assert((select count(*)=0 from public.vault_list_modules()),'analyst has no implicit module access');
reset role;
-- Direct-provider enrollment without a bootstrap approval must deny even AAL2.
insert into auth.mfa_factors values('30000000-0000-0000-0000-000000000099','00000000-0000-0000-0000-000000000004','verified','totp');
set role authenticated;
select public.test_assert(not public.check_mfa_approval(),'unapproved factor rejected');
select public.test_denied('select public.vault_list()');
reset role;
delete from auth.mfa_factors where id='30000000-0000-0000-0000-000000000099';
set role authenticated;
select public.test_denied('delete from vault_private.events');
reset role;
-- Failure of the audit sink must roll back a vault mutation.
create function vault_private.test_audit_failure() returns trigger language plpgsql as $$ begin raise exception 'test audit unavailable'; end $$;
create trigger test_audit_failure before insert on vault_private.events for each row execute function vault_private.test_audit_failure();
set role authenticated;
select public.test_login('00000000-0000-0000-0000-000000000002','aal2','10000000-0000-0000-0000-000000000002');
select public.test_denied('select public.vault_create(''20000000-0000-0000-0000-000000000002'',''rollback-test'',''{"v":1,"keyId":"test-v1","wrappedKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"AA=="}''::jsonb)');
reset role;
select public.test_assert(not exists(select 1 from vault_private.secrets where id='20000000-0000-0000-0000-000000000002'),'audit failure rolls back creation');
drop trigger test_audit_failure on vault_private.events;

-- Containment regression: seed state under the defective guards, then reapply the
-- corrective migration and prove it fails closed before administrator restoration.
insert into auth.users values ('00000000-0000-0000-0000-000000000006');
insert into auth.mfa_factors values
  ('30000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000006','verified','totp');
insert into public.workspace_members(user_id,role,active) values
  ('00000000-0000-0000-0000-000000000006','team_lead',true);
insert into vault_private.approved_factors values
  ('00000000-0000-0000-0000-000000000006','30000000-0000-0000-0000-000000000006');
insert into vault_private.bootstrap_tokens(user_id,token_hash,expires_at) values
  ('00000000-0000-0000-0000-000000000006',encode(sha256(convert_to(repeat('c',64),'UTF8')),'hex'),now()+interval '30 minutes');
insert into vault_private.sessions(id,user_id,expires_at) values
  ('10000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000006',now()+interval '1 hour');
insert into vault_private.grants(secret_id,user_id,expires_at) values
  ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006',now()+interval '1 hour');
\ir ../../supabase/migrations/202611290001_authorization_remediation.sql
select public.test_assert(not exists(select 1 from public.workspace_members where active),'containment deactivates every membership');
select public.test_assert(not exists(select 1 from vault_private.approved_factors),'containment clears every factor approval');
select public.test_assert(not exists(select 1 from vault_private.bootstrap_tokens),'containment clears bootstrap tokens');
select public.test_assert(not exists(select 1 from vault_private.sessions where revoked_at is null),'containment revokes observed sessions');
select public.test_assert(not exists(select 1 from vault_private.grants where expires_at>now()),'containment expires outstanding grants');
select public.test_assert(exists(select 1 from vault_private.account_security where user_id='00000000-0000-0000-0000-000000000006'),'containment sets account authentication cutoff');

update public.workspace_members set active=true where user_id='00000000-0000-0000-0000-000000000006';
insert into vault_private.approved_factors values
  ('00000000-0000-0000-0000-000000000006','30000000-0000-0000-0000-000000000006');
set role authenticated;
select public.test_login('00000000-0000-0000-0000-000000000006','aal2','10000000-0000-0000-0000-000000000006');
select set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{amr}',jsonb_build_array(jsonb_build_object('method','password','timestamp',extract(epoch from now()-interval '10 minutes')::bigint)))::text,false);
select public.test_assert(not public.check_workspace_session(),'reviewed membership cannot reuse a contained session');
select public.test_login('00000000-0000-0000-0000-000000000006','aal2','10000000-0000-0000-0000-000000000007');
select set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{amr}',jsonb_build_array(jsonb_build_object('method','password','timestamp',extract(epoch from now()+interval '1 second')::bigint)))::text,false);
select public.test_assert(public.check_workspace_session(),'fresh session allowed after reviewed restoration');
select public.test_assert(public.check_mfa_approval(),'reviewed factor approved after restoration');
reset role;

select 'SQL SECURITY TESTS PASSED' as result;
