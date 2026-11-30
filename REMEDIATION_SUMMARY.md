# Security remediation summary — V-01 through V-13

Date: 2026-11-07. Authorization/API correction update: 2026-11-29.
Durable access-workflow and action-audit update: 2026-11-29.
Baseline: `SYSTEM_FLAWS_AND_VULNERABILITIES_REPORT.md`.
The baseline report was preserved. This summary distinguishes implemented code,
local verification, and operator work that has not been performed.

**Deployment status: not deployed; live Supabase not modified; real-secret release
not approved.** Apply the full migration sequence, including the mandatory
`202611290001_authorization_remediation.sql` correction after
`202611080003_module_backend.sql`, then
`202611290002_quota_concurrency.sql` and
`202611290003_access_requests.sql`, before deploying the authentication and access
workflow changes. Do not rerun an already-applied migration. The correction
intentionally locks out existing access until administrator review and restoration
are complete. Follow `VAULT_OPERATIONS.md`. No production key was generated or read.

## Owner-selected architecture

The owner explicitly rejected AWS KMS in favor of free server-side Node.js crypto
with `process.env.ENCRYPTION_KEY`. The implementation uses AES-256-GCM envelope
encryption: random data key per value, authenticated record/owner binding, and a
root environment key wrapping each data key. There is no AWS SDK dependency or KMS
service. Environment-held keys do not provide HSM isolation; runtime/key compromise
is a residual risk. Provider hosting/database/email/Redis quotas still apply.

## 2026-11-29 authorization and API correction

`202611080003_module_backend.sql` introduced a critical authorization regression:
it approved every verified MFA factor, accepted fallback/synthetic session claims,
and promoted every Auth user to an active `team_lead`. The new
`202611290001_authorization_remediation.sql` restores strict AAL2, approved-factor,
session-ID and authentication-time checks. It also contains state created or
modified under the defective guards by deactivating memberships, clearing factor
approvals/bootstrap tokens, revoking observed sessions, expiring grants and setting
an account-wide authentication cutoff. This intentionally locks out all existing
memberships until an administrator reviews and explicitly restores legitimate
roles and factors. Old sessions are not trusted after containment.

The application now authorizes an administrator bootstrap token before first-factor
provider enrollment, immediately registers the factor, and always requires factor
approval for AAL2 workspace access. Authenticated mutating Route Handlers now
require exact `APP_ORIGIN`, reject non-same-origin Fetch Metadata when present, and
require JSON for JSON-body operations. Missing/unsafe origin configuration fails
closed. The unauthenticated CSP telemetry endpoint is intentionally not treated as
an authenticated mutation.

## 2026-11-29 durable access workflow and action audit

The former toast-only Review and Approve controls were replaced with durable
Server Actions and PostgreSQL operations in
`src/components/AccessWorkflowPages.tsx`,
`src/lib/vault/access-requests.ts` and
`supabase/migrations/202611290003_access_requests.sql`. Developers can create and
cancel their own pending requests; only the owning team lead can review and
approve/reject. A durable review is required before a decision, approval TTL is
capped by the request, and grant issuance is transactional with audit logging.
The interface keeps failures visible, restores retry controls and never shows a
success toast for a rejected operation.

An exhaustive static action audit covered 82 button sites across eight TSX files
plus form inputs, links, disclosures and modal controls. It found no current
rendered control whose only effect was a success prompt. Vault, account, MFA,
request, review, decision, cancellation, audit and direct grant/revoke controls
invoke real authenticated server/database operations. Navigation and clearly
labelled local security demonstrations remain intentionally local. The lease
renewal control now accurately opens a new request instead of claiming to extend
a grant directly. Missing product capabilities such as invitations, factor-reset
UI, provider rotation, incident lifecycle and workspace-wide kill switch are not
represented by fake working buttons.

The audit is source-based and supplemented by component tests; authenticated
browser operation against a configured Supabase project remains an external
release gate. Requestable metadata is intentionally visible workspace-wide to
developers but contains no ciphertext or payload. This is a single-owner decision
workflow, not two-person authorization.

## 2026-11-29 risk methodology implementation

STRIDE, PASTA, OCTAVE, FMEA and WSES are now implemented as a traceable
security-risk process, not as runtime protections or certifications. The
machine-readable [security/risk-register.json](security/risk-register.json)
contains 13 current risks, 16 STRIDE threats, 19 controls, 10 OCTAVE asset
profiles, seven PASTA stages and 13 release gates. The canonical WSES formula and
FMEA/RPN rules are defined in [security/RISK_METHODOLOGY.md](security/RISK_METHODOLOGY.md);
the older conflicting narrative formula is explicitly superseded.

`npm run risk:check` validates IDs, references, evidence paths, ownership, review
dates, scoring models and acceptance rules. `npm run risk:report` emits a
deterministic JSON artifact in CI. `npm run risk:release` is the separate blocking
decision for real-secret use. It currently returns **NO-GO** with 13 unresolved
gates; a structurally valid register is not release approval.

## Finding-by-finding disposition

| Finding | Implemented change and evidence | Verification / remaining boundary |
| --- | --- | --- |
| **V-01 Distributed throttling** | `src/lib/security/rate-limit.ts`, `client-address.ts`, login/account actions separate account/IP/global scopes. Vercel-overwritten IP header only; global login pressure is telemetry instead of an account lockout switch. | Unit tests cover limits/failure paths. Shared Redis/edge/provider limits must be configured and load-tested. Local mode/fallback is not distributed protection. No CAPTCHA/WAF service was provisioned. **Partially remediated operationally.** |
| **V-02 MFA bootstrap** | Single-use, expiring, hashed admin-issued tokens; enrollment-session binding; approved-factor table. `mfa/actions.ts` authorizes the token before provider enrollment and immediately calls `register_mfa_factor`; `MfaForm.tsx` requires the token. `access.ts` always enforces factor approval for AAL2. The corrective migration clears approvals created under the defective guard. | Node tests cover malformed/missing/replayed authorization, registration failure cleanup, token non-disclosure and unapproved direct-provider AAL2 denial. PostgreSQL tests cover approval and strict sessions. **Code remediated; mandatory migration, identity verification and administrator restoration required.** Existing factors are not blindly grandfathered after containment. |
| **V-03 Credential lifecycle** | `/account/` password change with current-password check and approved MFA; `/account/recover/` generic email request and explicit recovery-token verification on POST, existing TOTP retained, global revocation. | Node tests cover wrong password, missing MFA/member, token failure, failed code, failed revocation and success. **Code implemented; live SMTP/templates/provider reauthentication policy and recovery drill pending.** Lost-device recovery remains identity-verified administration. |
| **V-04 Audit durability** | Transactional append-only database events for vault reads/mutations, grants, bootstrap and revocation. `/audit/` renders real records, not generated rows. `audit.ts` also exports redacted auth events to a configured HTTPS append sink with idempotency IDs. | PostgreSQL tests verify denied direct deletion and rollback when audit insert fails; Node tests verify exporter field safety/failure. **Partially remediated:** DB admins remain trusted; auth export has no durable retry queue. Independent immutable/WORM retention, drains, monitoring and alerts need configuration. |
| **V-05 Session lifecycle** | Global Supabase sign-out plus immediate application revocation by session ID/authentication-time cutoff; DB checks enforce revocation independently. `access.ts` now always calls the strict session guard for protected workspace requests. `/account/` shows actual app-observed sessions. | Node/SQL tests cover global scope, revoked/stale unseen sessions, missing session/authentication-time claims and own inventory. **Code remediated; mandatory migration and live two-session testing required.** `SECURITY_DATA_ENABLED` controls account UI, not the base guard. Inventory is not provider-wide; unrelated services may accept copied JWTs until expiry. |
| **V-06 Real vault engine** | `src/lib/vault/{crypto,key,access}.ts`, `/vault/` actions/UI, private schema/RLS and checked RPCs. Create/list/reveal/replace/delete, owner-bound access, expiring grants/revoke, durable access requests/review/decision/cancellation, per-owner quota locks, optimistic version checks, bounded input/record/grant counts and strict encrypted-envelope shape. Client mock storage is removed from active secret navigation. | Real crypto tamper/substitution/rotation tests; PostgreSQL cross-user/AAL1/role/grant-expiry/access-workflow/audit-failure tests; 23 workflow component tests. **Core engine implemented, rollout disabled by default.** Single workspace; no dual approvals, automatic provider rotation, bulk rewrap, or independent pentest. These are not falsely represented as implemented. |
| **V-07 Legacy exposure** | `deploy-pages.yml` now manually deletes the obsolete Pages site; validation moved to `security-ci.yml`. README corrects the previous claim that changing the workflow removed the live site. `.vercelignore` excludes old ZIP/static exports from server deployment. | **Live retirement still pending:** run workflow or unpublish in GitHub settings and verify old URLs. Historical coursework archives/history are preserved, not destroyed or claimed sanitized. Rotate any genuinely exposed credentials. |
| **V-08 Supply chain** | All Actions use verified full 40-character SHAs. Added CODEOWNERS, SECURITY.md, Dependabot, database CI tests and CycloneDX SBOM generation/upload. | Dependency scan and local SBOM generation passed. **Code/config implemented;** branch protection, enforced code-owner review, private reporting, secret scanning and provider account controls require repository settings. |
| **V-09 Availability/DR** | `VAULT_OPERATIONS.md` documents backup/key restore, RPO/RTO evidence, incident containment, rollback, key rotation and outage policy. Quotas and bounded requests reduce abuse. | **Operational finding remains open:** no cloud backup/PITR, regional failover, tested recovery time, monitoring owner or live restore drill is claimed. Auth/database failure stays closed. |
| **V-10 Misleading claims** | Persistent SIMULATED / DEMO ONLY notice and module badges; false FIDO2/zero-plaintext/kill-switch settings corrected; inert toggles replaced with unavailable labels. Actual vault/audit/account pages are linked separately; synthetic audit page removed from navigation. The exhaustive 2026-11-29 action audit found no rendered toast-only success control and replaced Review/Approve/Reject, request, cancellation and lease-renewal behavior with accurately described durable operations. Documentation now matches the complete migration sequence, current input limits, read-authorization semantics and validation counts. | Source/action audit, component interaction tests and build checks passed locally. Sample dashboards remain coursework simulations and are not security measurements. Plaintext reveal, workspace-wide requestable metadata and unimplemented automation are explicitly described. **Local UI/documentation remediation implemented; authenticated browser review after live rollout remains pending.** |
| **V-11 Redis outage lockout** | Bounded local counters maintained during healthy operation; transient outage uses a 15-second circuit breaker and emits degradation telemetry. Known denials, bad credentials and malformed config are not bypassed. | Unit tests cover outage fallback exhaustion and malformed responses. **Code remediated with explicit availability tradeoff:** multi-instance protection degrades until shared service recovers; edge/provider controls remain required. |
| **V-12 CSP/browser controls** | CSP report-uri/report-to, Reporting-Endpoints from fixed APP_ORIGIN, bounded/sanitized `/api/csp-report/`, COOP/CORP. Existing nonce policy retained. | Production HTTP checks verify headers, sanitized reporting and 8KiB report cap. **Partially remediated:** style-src unsafe-inline remains for existing styling; no false claim of full CSP closure. Operational report collection/alerts pending. |
| **V-13 Headers** | `poweredByHeader:false`; HSTS adds includeSubDomains/preload. | Local production HTTP confirms absent X-Powered-By and exact HSTS. **Code remediated;** operator must verify HTTPS on custom-domain subdomains. Header does not constitute browser preload-list registration or TLS scanner verification. |

## Changed paths

- Deployment/governance: `.github/workflows/deploy-pages.yml`,
  `.github/workflows/security-ci.yml`, `.github/dependabot.yml`, `.github/CODEOWNERS`,
  `.github/SECURITY.md`, `.vercelignore`, `README.md`, `.env.example`, `next.config.ts`.
- Auth/resilience: `src/lib/auth/access.ts`, `src/lib/security/{rate-limit,client-address,audit,csrf}.ts`,
  `src/app/login/actions.ts`, `src/app/mfa/actions.ts`, `src/components/MfaForm.tsx`,
  `src/app/api/{provision-secret,secrets-directory}/route.ts`.
- Account flows: `src/app/account/actions.ts`, `src/app/account/page.tsx`,
  `src/app/account/recover/page.tsx`, `src/components/AccountForms.tsx`.
- Vault: `src/lib/vault/{access,crypto,key,access-requests,modules}.ts`,
  `src/app/vault/actions.ts`, `src/app/vault/page.tsx`,
  `src/components/VaultPanel.tsx`, `src/app/provision-secret/page.tsx`,
  `src/app/secrets-directory/page.tsx`, `src/app/access-requests/actions.ts`,
  `src/components/AccessWorkflowPages.tsx`.
- Audit/transport/UI: `src/app/audit/page.tsx`, `src/app/api/csp-report/route.ts`,
  `src/proxy.ts`, `src/components/{DemoNotice,LoginForm,RoleWorkspace}.tsx`,
  `src/app/globals.css`.
- Risk governance: `security/risk-register.json`, `security/RISK_METHODOLOGY.md`,
  `scripts/security/risk-register.mjs`, `package.json`, `.gitignore`,
  `.github/workflows/security-ci.yml`.
- Database: `supabase/migrations/202611070002_vault_security.sql`,
  `supabase/migrations/202611080003_module_backend.sql`,
  `supabase/migrations/202611290001_authorization_remediation.sql`,
  `supabase/migrations/202611290002_quota_concurrency.sql`,
  `supabase/migrations/202611290003_access_requests.sql`,
  `supabase/admin/issue_bootstrap_token.sql`.
- Tests: `tests/{account,auth,hardening,vault,csrf,risk-register,access-requests}.test.mjs`,
  `tests/components/AccessWorkflowPages.test.tsx`,
  `tests/sql/{bootstrap,vault-security}.sql`. Prior sample regression tests retained.
- Documentation: `VAULT_OPERATIONS.md`, `REMEDIATION_SUMMARY.md`, `README.md`,
  `SUPABASE_AUTH_SETUP.md`, `ACTIVITY_6_BACKEND_MODULES.md`,
  `ACTIVITY_6_FRONTEND_BACKEND_INTEGRATION.md`, `.env.example`,
  `security/RISK_METHODOLOGY.md`, `SECURITY_APPLIED_PRINCIPLES.md` supersession notice.

## Local verification

- `npm run test:security`: **86 tests passed**, including 14 risk-methodology
  regression tests and nine durable access-workflow/source-wiring tests.
- `npm run test:components`: **23 tests passed**, including Review, Approve,
  Reject, request, cancellation, failure and renewal-navigation interactions.
- `npm run risk:check`: **passed** with 13 risks, 16 STRIDE threats and 19 controls.
- `npm run risk:report`: **passed**; deterministic output records 10 OCTAVE assets,
  seven PASTA stages, 13 release gates, highest current WSES V-07 = 76.0 (High),
  and real-secret release **NO-GO** with 13 unresolved gates.
- `npm run risk:release`: returned the expected exit code **2** and listed the
  13 unresolved blocking gates; no operational gate was marked complete without
  evidence.
- `npx tsc --noEmit`: **passed**.
- `npm run build`: **passed**, including new vault/account/audit/report routes.
- `npm run lint`: **zero errors**, one preexisting unused-variable warning in a
  coursework helper under `.github/prompts/design-system/scripts/`.
- PostgreSQL 17 isolated, network-disabled container: all six migrations applied;
  `tests/sql/vault-security.sql` **passed**, including strict missing-claim/session
  denials, containment/reviewed-restoration, quota boundaries, access-request
  authorization, review-before-decision, TTL caps, expiry, cancellation and
  audit-failure rollback. Tests use fixture users and simulated trusted PostgREST
  claims, not real Supabase accounts or a provider auth server.
- Full `npm audit`: **0 known vulnerabilities** at verification time.
- `npm sbom --sbom-format cyclonedx`: **passed**, 388 components.
- `git diff --check`: **passed**.
- Local production HTTP: nine protected routes denied anonymous/forged cookies;
  recovery request form loads; X-Powered-By absent; HSTS/COOP/CORP/CSP reporting and
  no-store verified; CSP report accepted without retaining supplied URL/sample;
  oversized report rejected with HTTP 413.
- Browser: unauthenticated `/mfa/` redirected to `/login/`, the disabled
  unconfigured sign-in state rendered, and no console errors/warnings appeared.
  The authenticated MFA form was not exercised because no Supabase project/account
  credentials were provided.

No deployments, live migrations, email delivery, real MFA enrollment/recovery,
Redis outage, live key provisioning, Pages deletion, repository-setting changes,
backup restore or independent penetration test were performed. These are explicit
release gates, not tests silently treated as passed.

## References used

- [Supabase password recovery](https://supabase.com/docs/guides/auth/passwords)
  and [email templates](https://supabase.com/docs/guides/auth/auth-email-templates).
- [Vercel ingress header behavior](https://vercel.com/docs/headers/request-headers).
- Installed Next.js 16.4.5 Server Actions/data-security guides; official Actions
  repositories queried to resolve commit SHAs.

The implementation improves the system substantially, but this document does not
assert that all 13 findings are operationally closed or that no critical flaws can
remain. The live retirement, key/backup custody, provider configuration and
independent assurance gates must be completed before real-secret production use.
