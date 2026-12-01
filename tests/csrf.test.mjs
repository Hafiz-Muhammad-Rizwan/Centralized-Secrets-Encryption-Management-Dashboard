import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(path, imports = {}, env = {}) {
  const code = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = {
    exports: {}, process: { env }, URL, Request, Response, AbortSignal, fetch,
    require(name) {
      if (!(name in imports)) throw Error(`Unexpected import: ${name}`);
      return imports[name];
    },
  };
  vm.runInNewContext(code, context);
  return context.exports;
}

const origin = 'https://app.example.com';
const env = { APP_ORIGIN: origin, NODE_ENV: 'production' };
const jsonHeaders = { origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' };

function request(url, method, headers = jsonHeaders, body = '{}') {
  return new Request(url, { method, headers, ...(body === undefined ? {} : { body }) });
}

test('mutation validation requires canonical origin, same-origin fetch metadata and JSON content type', () => {
  const { mutationRequestError } = load('src/lib/security/csrf.ts', {}, env);
  assert.equal(mutationRequestError(request(`${origin}/api/provision-secret`, 'POST'), true), null);
  assert.equal(mutationRequestError(request(`${origin}/api/provision-secret`, 'POST', { ...jsonHeaders, 'content-type': 'application/json; charset=utf-8' }), true), null);
  for (const headers of [
    {},
    { ...jsonHeaders, origin: 'https://evil.example' },
    { ...jsonHeaders, origin: 'null' },
  ]) {
    assert.equal(mutationRequestError(request(`${origin}/api/provision-secret`, 'POST', headers), true), 'origin');
  }
  assert.equal(mutationRequestError(request(`${origin}/api/provision-secret`, 'POST', { ...jsonHeaders, 'sec-fetch-site': 'same-site' }), true), 'fetch-site');
  assert.equal(mutationRequestError(request(`${origin}/api/provision-secret`, 'POST', { ...jsonHeaders, 'sec-fetch-site': 'cross-site' }), true), 'fetch-site');
  for (const contentType of [undefined, 'text/plain', 'application/x-www-form-urlencoded']) {
    const headers = { ...jsonHeaders };
    if (contentType) headers['content-type'] = contentType;
    else delete headers['content-type'];
    assert.equal(mutationRequestError(request(`${origin}/api/provision-secret`, 'POST', headers), true), 'content-type');
  }
  assert.equal(mutationRequestError(request(`${origin}/api/secrets-directory?id=1`, 'DELETE', { origin, 'sec-fetch-site': 'same-origin' })), null);
});

test('unsafe or missing APP_ORIGIN fails closed', () => {
  for (const configured of [undefined, '', 'not a url', 'http://app.example.com', 'https://user:pass@app.example.com', 'https://app.example.com/path', 'https://app.example.com/?token=x', 'https://app.example.com/#fragment']) {
    const { mutationRequestError } = load('src/lib/security/csrf.ts', {}, { ...env, APP_ORIGIN: configured });
    assert.equal(mutationRequestError(request(`${origin}/api/provision-secret`, 'POST'), true), 'origin');
  }
  const local = load('src/lib/security/csrf.ts', {}, { APP_ORIGIN: 'http://localhost:3000', NODE_ENV: 'development' });
  assert.equal(local.mutationRequestError(request('http://localhost:3000/api/provision-secret', 'POST', { origin: 'http://localhost:3000', 'content-type': 'application/json' }), true), null);
});

function route(path, moduleMocks) {
  const nextResponse = { json: (body, init) => new Response(JSON.stringify(body), { status: init?.status ?? 200, headers: { 'content-type': 'application/json' } }) };
  const csrf = load('src/lib/security/csrf.ts', {}, env);
  return load(path, { 'next/server': { NextResponse: nextResponse }, '@/lib/security/csrf': csrf, ...moduleMocks }, env);
}

test('provision and rotation routes reject CSRF before invoking vault operations', async () => {
  for (const [path, method, mockName, mock] of [
    ['src/app/api/provision-secret/route.ts', 'POST', 'provisionModuleSecret', { provisionModuleSecret: async () => ({ error: '' }) }],
    ['src/app/api/secrets-directory/route.ts', 'POST', 'rotateModuleSecret', { rotateModuleSecret: async () => ({ error: '' }) }],
  ]) {
    let calls = 0;
    const mocks = { ...mock, [mockName]: async () => { calls++; return { error: '' }; } };
    const handler = route(path, { '@/lib/vault/modules': mocks }).POST;
    for (const headers of [{}, { ...jsonHeaders, origin: 'https://evil.example' }, { ...jsonHeaders, 'sec-fetch-site': 'same-site' }]) {
      assert.equal((await handler(request(`${origin}/api/test`, method, headers))).status, 403);
    }
    assert.equal((await handler(request(`${origin}/api/test`, method, { ...jsonHeaders, 'content-type': 'text/plain' }))).status, 415);
    assert.equal(calls, 0);
    assert.equal((await handler(request(`${origin}/api/test`, method))).status, path.includes('provision') ? 201 : 200);
    assert.equal(calls, 1);
  }
});

test('delete route validates origin for query and JSON forms before deletion', async () => {
  let calls = 0;
  const handler = route('src/app/api/secrets-directory/route.ts', {
    '@/lib/vault/modules': {
      listModuleSecrets: async () => ({ error: '' }),
      rotateModuleSecret: async () => ({ error: '' }),
      deleteModuleSecret: async () => { calls++; return { error: '' }; },
    },
  }).DELETE;
  assert.equal((await handler(request(`${origin}/api/secrets-directory?id=123`, 'DELETE', { origin: 'https://evil.example' }, undefined))).status, 403);
  assert.equal(calls, 0);
  assert.equal((await handler(request(`${origin}/api/secrets-directory?id=123`, 'DELETE', { origin, 'sec-fetch-site': 'same-origin' }, undefined))).status, 200);
  assert.equal(calls, 1);
  assert.equal((await handler(request(`${origin}/api/secrets-directory`, 'DELETE', { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'text/plain' }))).status, 415);
  assert.equal(calls, 1);
  assert.equal((await handler(request(`${origin}/api/secrets-directory`, 'DELETE'))).status, 200);
  assert.equal(calls, 2);
});
