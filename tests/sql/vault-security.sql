-- Isolated PostgreSQL regression suite: simulated, trusted PostgREST JWT claims.
-- Never run in a live project. Fixture users contain no credentials.
create function public.test_assert(ok boolean, label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Assertion failed: %',label; end if; end $$;
create function public.test_denied(statement text) returns void language plpgsql as $$
begin
  begin execute statement; exception when insufficient_privilege or raise_exception then return; end;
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
select public.test_assert(public.check_workspace_session(),'fresh session allowed after reviewed restoration');
select public.test_assert(public.check_mfa_approval(),'reviewed factor approved after restoration');
reset role;

select 'SQL SECURITY TESTS PASSED' as result;
