import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(imports = {}) {
  const code = ts.transpileModule(readFileSync('src/lib/vault/access-requests.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = {
    exports: {},
    require(name) {
      if (name === 'server-only') return {};
      if (!(name in imports)) throw Error(`Unexpected import: ${name}`);
      return imports[name];
    },
  };
  vm.runInNewContext(code, context);
  return context.exports;
}

const plain = (value) => JSON.parse(JSON.stringify(value));

const owner = '00000000-0000-4000-8000-000000000001';
const developer = '00000000-0000-4000-8000-000000000002';
const secretId = '20000000-0000-4000-8000-000000000001';
const requestId = '30000000-0000-4000-8000-000000000001';

function deps(overrides = {}) {
  const calls = overrides.calls ?? [];
  const access = overrides.access ?? { role: 'developer', userId: developer };
  const rpc = overrides.rpc ?? (async () => ({ error: null, data: null }));
  return {
    calls,
    api: load({
      './access': {
        vaultAccess: async () => {
          if (overrides.accessThrows) throw Error('private access detail');
          return {
            access,
            client: {
              rpc: async (name, args) => {
                calls.push({ rpc: name, args });
                return rpc(name, args);
              },
            },
          };
        },
      },
      '@/lib/security/rate-limit': { allowAttempt: overrides.allowAttempt ?? (async () => true) },
    }),
  };
}

const requestRow = {
  id: requestId,
  secret_id: secretId,
  secret_name: 'payments-prod',
  environment: 'PROD',
  requester_id: developer,
  purpose: 'PLAT-1842 debug checkout',
  requested_ttl_minutes: 60,
  status: 'pending',
  requested_at: '2026-11-29T10:00:00.000Z',
  reviewed_at: null,
  reviewed_by: null,
  decided_at: null,
  decision_note: '',
  grant_expires_at: null,
};

test('requestable secret listing is developer-only and filters malformed rows', async () => {
  const row = { id: secretId, name: 'payments-prod', environment: 'PROD', service: 'Checkout API', has_active_grant: false };
  const success = deps({ rpc: async () => ({ error: null, data: [row, { ...row, id: 'invalid' }, null] }) });
  const result = await success.api.listRequestableSecrets();
  assert.equal(result.error, '');
  assert.deepEqual(plain(result.data), [{ id: secretId, name: 'payments-prod', environment: 'PROD', service: 'Checkout API', hasActiveGrant: false }]);
  assert.equal(success.calls[0].rpc, 'vault_list_requestable');

  for (const role of ['team_lead', 'security_analyst']) {
    const denied = deps({ access: { role, userId: owner } });
    assert.ok((await denied.api.listRequestableSecrets()).error);
    assert.equal(denied.calls.length, 0);
  }
});

test('request history accepts only lead or developer roles and returns validated records', async () => {
  const success = deps({ rpc: async () => ({ error: null, data: [requestRow, { ...requestRow, requested_ttl_minutes: 15 }, null] }) });
  const result = await success.api.listAccessRequests();
  assert.equal(result.error, '');
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0].id, requestId);
  assert.equal(result.data[0].secretId, secretId);
  assert.equal(success.calls[0].rpc, 'vault_list_access_requests');

  const analyst = deps({ access: { role: 'security_analyst', userId: owner } });
  assert.ok((await analyst.api.listAccessRequests()).error);
  assert.equal(analyst.calls.length, 0);
});

test('active grants are parsed without exposing envelopes or plaintext', async () => {
  const row = { secret_id: secretId, secret_name: 'payments-prod', environment: 'PROD', service: 'Checkout API', expires_at: '2026-11-29T11:00:00.000Z' };
  const success = deps({ rpc: async () => ({ error: null, data: [row, { ...row, secret_id: 'invalid' }] }) });
  const result = await success.api.listActiveGrants();
  assert.equal(result.error, '');
  assert.deepEqual(plain(result.data), [{ secretId, secretName: 'payments-prod', environment: 'PROD', service: 'Checkout API', expiresAt: '2026-11-29T11:00:00.000Z' }]);
  assert.equal(success.calls[0].rpc, 'vault_list_my_grants');
});

test('access request creation validates before access and sends trimmed durable input', async () => {
  const invalid = [
    null,
    {},
    { secretId: 'invalid', purpose: 'PLAT-1842 debug checkout', ttlMinutes: 60 },
    { secretId, purpose: 'tiny', ttlMinutes: 60 },
    { secretId, purpose: 'bad\npurpose', ttlMinutes: 60 },
    { secretId, purpose: 'PLAT-1842 debug checkout', ttlMinutes: 15 },
  ];
  for (const input of invalid) {
    const rejected = deps();
    assert.ok((await rejected.api.createAccessRequest(input)).error);
    assert.equal(rejected.calls.length, 0);
  }

  const calls = [];
  const success = deps({
    calls,
    rpc: async () => ({ error: null, data: requestId }),
  });
  const result = await success.api.createAccessRequest({ secretId, purpose: '  PLAT-1842 debug checkout  ', ttlMinutes: 60 });
  assert.equal(result.error, '');
  assert.deepEqual(plain(result.data), { id: requestId });
  assert.deepEqual(plain(calls[0]), {
    rpc: 'vault_create_access_request',
    args: { secret_id: secretId, purpose: 'PLAT-1842 debug checkout', ttl_minutes: 60 },
  });
});

test('creation, review, decision, and cancellation enforce roles and rate limits', async () => {
  const lead = deps({ access: { role: 'team_lead', userId: owner } });
  assert.ok((await lead.api.createAccessRequest({ secretId, purpose: 'PLAT-1842 debug checkout', ttlMinutes: 60 })).error);
  assert.equal(lead.calls.length, 0);

  const developerReview = deps();
  assert.ok((await developerReview.api.reviewAccessRequest(requestId)).error);
  assert.ok((await developerReview.api.decideAccessRequest({ requestId, approved: true, ttlMinutes: 60, note: '' })).error);
  assert.equal(developerReview.calls.length, 0);

  const limited = deps({ allowAttempt: async () => false });
  assert.ok((await limited.api.createAccessRequest({ secretId, purpose: 'PLAT-1842 debug checkout', ttlMinutes: 60 })).error);
  assert.ok((await limited.api.reviewAccessRequest(requestId)).error);
  assert.ok((await limited.api.decideAccessRequest({ requestId, approved: false, ttlMinutes: null, note: '' })).error);
  assert.ok((await limited.api.cancelAccessRequest(requestId)).error);
  assert.equal(limited.calls.length, 0);
});

test('review records only a valid owner request and hides provider errors', async () => {
  const calls = [];
  const success = deps({ calls, access: { role: 'team_lead', userId: owner } });
  const result = await success.api.reviewAccessRequest(requestId);
  assert.equal(result.error, '');
  assert.deepEqual(plain(calls[0]), { rpc: 'vault_review_access_request', args: { request_id: requestId } });

  const failure = deps({ access: { role: 'team_lead', userId: owner }, rpc: async () => ({ error: Error('relation vault_private.secrets does not exist') }) });
  const failed = await failure.api.reviewAccessRequest(requestId);
  assert.ok(failed.error);
  assert.ok(!failed.error.includes('vault_private'));
});

test('decision maps approval and rejection inputs and rejects inconsistent TTLs', async () => {
  const invalid = [
    { requestId: 'invalid', approved: true, ttlMinutes: 60, note: '' },
    { requestId, approved: 'yes', ttlMinutes: 60, note: '' },
    { requestId, approved: true, ttlMinutes: 15, note: '' },
    { requestId, approved: true, ttlMinutes: null, note: '' },
    { requestId, approved: false, ttlMinutes: 60, note: '' },
    { requestId, approved: false, ttlMinutes: null, note: 'bad\nnote' },
  ];
  for (const input of invalid) {
    const rejected = deps({ access: { role: 'team_lead', userId: owner } });
    assert.ok((await rejected.api.decideAccessRequest(input)).error);
    assert.equal(rejected.calls.length, 0);
  }

  const approvalCalls = [];
  const approval = deps({ calls: approvalCalls, access: { role: 'team_lead', userId: owner } });
  const approved = await approval.api.decideAccessRequest({ requestId, approved: true, ttlMinutes: 30, note: '  deployment approved  ' });
  assert.equal(approved.error, '');
  assert.deepEqual(plain(approvalCalls[0]), {
    rpc: 'vault_decide_access_request',
    args: { request_id: requestId, approved: true, approved_ttl_minutes: 30, decision_note: 'deployment approved' },
  });

  const rejectionCalls = [];
  const rejection = deps({ calls: rejectionCalls, access: { role: 'team_lead', userId: owner } });
  const rejected = await rejection.api.decideAccessRequest({ requestId, approved: false, ttlMinutes: null, note: '' });
  assert.equal(rejected.error, '');
  assert.deepEqual(plain(rejectionCalls[0].args), { request_id: requestId, approved: false, approved_ttl_minutes: null, decision_note: '' });
});

test('pending request cancellation is requester-only and access failures are generic', async () => {
  const calls = [];
  const success = deps({ calls });
  const result = await success.api.cancelAccessRequest(requestId);
  assert.equal(result.error, '');
  assert.deepEqual(plain(calls[0]), { rpc: 'vault_cancel_access_request', args: { request_id: requestId } });

  const wrongRole = deps({ access: { role: 'team_lead', userId: owner } });
  assert.ok((await wrongRole.api.cancelAccessRequest(requestId)).error);
  assert.equal(wrongRole.calls.length, 0);

  const unavailable = deps({ accessThrows: true });
  const failed = await unavailable.api.cancelAccessRequest(requestId);
  assert.ok(failed.error);
  assert.ok(!failed.error.includes('private access detail'));
});

test('role workspace renders durable workflow pages instead of toast-only placeholders', () => {
  const source = readFileSync('src/components/RoleWorkspace.tsx', 'utf8');
  assert.match(source, /import \{[\s\S]*ApprovalQueuePage[\s\S]*\} from "\.\/AccessWorkflowPages"/);
  assert.match(source, /case "Approval queue": return <ApprovalQueuePage/);
  assert.match(source, /case "Request access": return <RequestAccessPage/);
  assert.match(source, /case "Request history": return <RequestHistoryPage/);
  assert.match(source, /case "My active leases": return <MyActiveLeasesPage/);
  assert.doesNotMatch(source, /showModal/);
  assert.doesNotMatch(source, /onAction=\{\(\) => triggerToast\(\)\}/);
  assert.doesNotMatch(source, /Simulation updated; no server-side security action was performed/);
});
