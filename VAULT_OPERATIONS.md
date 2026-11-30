# Vault rollout and operations

This is an implementation and operator runbook, not evidence of production approval.
The owner selected **Node.js crypto + environment-held encryption keys**, not AWS
KMS. No paid key-management service or new production dependency is required.
Hosting, database, Redis and email services still have their own quotas/pricing.

## Apply before protected workspace access or the encrypted vault

The current server guard always calls `check_workspace_session()`, and AAL2 access
also requires `check_mfa_approval()`. The security migration is therefore
mandatory for workspace access, not only for vault/account UI features.
`SECURITY_DATA_ENABLED` and `VAULT_ENABLED` below control feature exposure; they do
not disable the base session or factor-approval checks.

1. Back up the project and record trusted pre-incident memberships, verified MFA
   factors, sessions and grants. Do not treat roles or factors created while
   `202611080003` was active as legitimate without independent review.
2. In a staging Supabase project, run the existing membership migration if not
   already applied, then `supabase/migrations/202611070002_vault_security.sql`,
   `supabase/migrations/202611080003_module_backend.sql`,
   `supabase/migrations/202611290001_authorization_remediation.sql`,
   `supabase/migrations/202611290002_quota_concurrency.sql`, and finally
   `supabase/migrations/202611290003_access_requests.sql`. The second vault
   migration adds the Activity 6 module metadata columns and RPCs. The correction
   contains its authorization regression; the quota migration serializes
   per-owner creation, and the access-request migration adds durable request,
   review, decision, cancellation and grant-listing workflows. Do not run the
   original create-table migration twice, and do not edit an already-applied
   migration.
3. Understand the correction before running it on a live project. It deactivates
   **all** memberships, clears **all** factor approvals and bootstrap tokens,
   revokes observed sessions, expires outstanding grants, and sets an
   account-wide authentication-time cutoff for every existing Auth user. This is
   intentional fail-closed containment, not a transparent upgrade. The initial
   `202611070002` grandfathering of verified factors is superseded; those approvals
   are cleared and must be reviewed explicitly.
4. Verify the migration against your Supabase version (it reads
   `auth.mfa_factors`). PostgreSQL fixture tests are not a live Supabase test.
   Keep `vault_private` OUT of the Data API exposed schemas. Never grant app roles
   access to its tables or private functions. Public RPC functions recheck the
   caller, role, MFA approval, session and secret ownership/grant independently.
5. Enable Supabase TOTP. First-factor enrollment requires an administrator-issued,
   identity-verified bootstrap token from `supabase/admin/issue_bootstrap_token.sql`.
   The app authorizes that token before provider enrollment and immediately
   registers the factor. Direct-provider enrollment without approval is denied for
   both workspace and vault access. Do not publish approval SQL as an RPC.
6. Configure the environment below and test with dedicated accounts. Missing
   session/approval RPCs, AAL1 vault requests or unapproved verified factors deny
   access. Enable account/vault features only after restoration and the remaining
   operational gates pass. No live project was modified by this work.

### Administrator review and restoration after containment

Keep protected routes unavailable until review is complete. Compare the current
inventory with trusted records; `202611080003` may have overwritten roles with
`team_lead` and auto-approved factors.

```sql
select m.user_id, m.role, m.active, f.id as factor_id, f.factor_type, f.status,
       f.created_at, f.updated_at
from public.workspace_members m
left join auth.mfa_factors f on f.user_id = m.user_id
order by m.user_id, f.created_at;
```

Restore only reviewed identities and factors in one administrator transaction.
Replace the example UUIDs and roles with the approved inventory; do not use a
blanket “all users” update.

```sql
begin;

insert into public.workspace_members(user_id, role, active)
values
  ('00000000-0000-0000-0000-000000000001', 'developer', true),
  ('00000000-0000-0000-0000-000000000002', 'security_analyst', true)
on conflict (user_id) do update
  set role = excluded.role, active = true;

insert into vault_private.approved_factors(user_id, factor_id)
values
  ('00000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002')
on conflict (factor_id) do nothing;

commit;
```

Each approved factor must already belong to that user and be `verified` TOTP.
Users must then start a **new sign-in/MFA session**; the containment cutoff rejects
old authentication times even if a provider JWT otherwise remains valid. Review
provider sessions separately. Reissue grants only after confirming the secret
owner, recipient and intended expiry. Record the review and verify the
`authorization_containment_applied` event plus denied-access tests before enabling
`VAULT_ENABLED`.

## Environment

Keep `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
Never use a Supabase service-role key for this application.

| Variable | Purpose |
| --- | --- |
| `APP_ORIGIN` | Canonical HTTPS origin, e.g. `https://your-app.vercel.app`; no path/query. Used for recovery, CSP reporting and exact-origin validation of authenticated mutating API requests. Missing/unsafe values make those mutations fail closed. |
| `SECURITY_DATA_ENABLED=true` | Enable account session inventory/revocation UI and mutations; required for the real vault. Base workspace session and MFA-approval checks always run after the mandatory security migration. |
| `VAULT_ENABLED=true` | Explicitly enable real storage after rollout verification. Omit/false until ready. |
| `ENCRYPTION_KEY` | Server-only 32 random bytes encoded as canonical base64. Never prefix with NEXT_PUBLIC. |
| `ENCRYPTION_KEY_ID` | Non-secret version, default `v1`; change when replacing the root key. |
| `ENCRYPTION_PREVIOUS_KEYS` | Optional server-only JSON object of old version IDs to old base64 keys for controlled rotation. Protect exactly like the active key. |
| `SECURITY_REDIS_REST_URL`, `SECURITY_REDIS_REST_TOKEN` | Shared REST limiter credentials; use both, HTTPS origin only. |
| `SECURITY_AUDIT_SINK_URL`, `SECURITY_AUDIT_SINK_TOKEN` | Optional authenticated HTTPS JSON append endpoint; configure storage, retention and alerts at the receiver. |

Generate the encryption key **locally**, for example:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Put the result in the hosting provider's protected environment settings and a
separate encrypted offline backup. Do not paste it into chat, source control,
public build variables, issue trackers, screenshots or logs. Never use a password
or a repeated/zero-filled byte string as the key. Do not generate a new key on each
deployment. Use different keys and Supabase projects for preview/test/production.

Each value gets a fresh 256-bit data key and random 96-bit IV. AES-256-GCM protects
the value; another AES-256-GCM operation wraps the data key using ENCRYPTION_KEY.
Both authenticate the record ID and owner ID. The database holds only ciphertext,
wrapped keys, IVs and tags for values; names, identities and timestamps remain
plaintext metadata. The root key is not in the database. This is **not** an HSM or
managed KMS: app-runtime compromise can access the environment key. JavaScript
strings/SDK/browser copies cannot be guaranteed securely erased. Authorized reveal
necessarily delivers plaintext to a browser; hiding it after 30 seconds cannot
revoke a copy. Do not claim zero-plaintext exposure or end-to-end encryption.

Rotation: securely retain the old key under its old ID in ENCRYPTION_PREVIOUS_KEYS,
set a new random ENCRYPTION_KEY and a new ENCRYPTION_KEY_ID, and redeploy. Newly
created/replaced values use the new key. Existing values require their old key
until explicitly replaced/re-encrypted and backups have aged out. There is no bulk
rewrap tool in this release. Never remove old keys until a restore/decrypt drill
proves they are no longer needed. Changing environment keys does not rotate
credentials at external providers.

## Account recovery and sessions

Set Supabase Site URL to APP_ORIGIN and allow your exact recovery URL. Configure
custom SMTP/delivery and abuse settings as appropriate for your plan. The Supabase
**Reset Password** email template must link to:

```html
<a href="{{ .SiteURL }}/account/recover/?token_hash={{ .TokenHash }}">Reset password</a>
```

The app consumes `type: recovery` only on form POST, not link GET (email scanners
must not consume it). No arbitrary `next` URL is accepted. Query tokens must be
redacted in external access logs; the app uses no-referrer and no-store and never
logs them. Enrolled users must also supply a TOTP code during reset. If a code is
wrong, the email token may already be consumed; request a new link. Unsupported
factors or lost devices need administrative identity-verified recovery, not an MFA
bypass. Secure password-change settings at Supabase may require additional provider
reauthentication; verify those settings against this flow before rollout.

Password change requires an active approved AAL2 session plus the current password,
checked without overwriting its cookies. It revokes app sessions before changing
the password, then requests Supabase global sign-out. A partial provider failure is
shown as an error, not success. App revocation uses both session IDs and an
account-wide authentication-time cutoff, so previously unseen old sessions are
also rejected. All vault SQL operations independently enforce this check.

`/account/` lists the most recent 100 sessions observed by this app, not every
Supabase device. Provider access JWTs can still be valid until expiry for unrelated
services; immediate revocation is enforced by this app/database's checks. The
workspace guard and vault SQL enforce revocation regardless of
`SECURITY_DATA_ENABLED`; that flag only exposes the account management features.
Direct Supabase Auth token issuance and APIs outside this application need their
own controls.

## Access and audit semantics

Team leads create up to 100 secrets each. Owning leads can replace/delete values
and grant/revoke another active member for one hour in the UI (SQL bounds expiry
to 24 hours). The SQL grant limit is 100 recipients per secret. There is no automatic
team-lead access to another owner's secrets; analysts see audit events but do not
implicitly decrypt secrets. Lists are bounded to the latest 100 accessible records.
Use appropriately scoped accounts rather than granting more than a user can review.
This is a single-workspace model, not a multi-tenant organization service.

Developers can request access to ciphertext-free workspace metadata, including
name, environment and service. They can see only their own request history,
cancel their own pending requests and list their active grants. A secret owner
must durably record a review before approving or rejecting a request. Approval
issues a grant through the existing vault grant path, cannot exceed the requested
TTL and expires automatically. Request, review, decision and cancellation events
are transactional; an audit-write failure rolls the operation back. This replaces
toast-only review controls with real database operations, but remains a
single-owner decision workflow rather than two-person approval.

Creation/replacement/deletion/grants and read authorization insert audit events in
the same PostgreSQL transaction. Failure to append blocks/rolls back the operation.
Application roles cannot directly read/write private tables. Analysts see the most
recent 100 database events at `/audit/`; others see their own. A read-authorization
event means ciphertext retrieval was authorized, not that decryption succeeded.
These logs are append-only **against application roles**, not tamper-proof against
database administrators or backup operators. Logs persist after secret deletion.
Retention, archival, monitoring and independent WORM storage remain operator work.

Authentication events remain redacted stdout JSON and can additionally POST to the
configured sink. The receiver must durably append, deduplicate `Idempotency-Key`,
restrict readers and enforce retention. Failed export emits `audit_export_failed`;
there is no durable retry queue in the app. Configure a platform stdout log drain
and alerts for guaranteed collection. Auth events exported there are not falsely
shown as database vault events in the UI.

## Limiter and outage policy

Shared Redis counters separate account, Vercel ingress IP, and global pressure.
The application trusts the Vercel-overwritten `x-vercel-forwarded-for` only when
running on Vercel. Other hosting/proxies require their own trusted edge limiter;
no arbitrary forwarded header is treated as an IP identity. Global login pressure
is telemetry, not a switch that locks every account. Account/IP attempts are gated.

Valid Redis outages switch to a bounded local limiter and 15-second circuit breaker
with a `rate_limit_degraded` event. Local counters are maintained while Redis is
healthy, so an outage does not reset attempts. Known Redis denials and invalid
configuration stay denied. Local fallback is **not distributed protection** and
cannot guarantee the same limits across serverless instances. Configure Supabase
provider limits and Vercel edge/WAF controls before public real-secret access.

Supabase/auth/database outages fail closed; they cannot safely degrade into cached
roles or unauthenticated reads. Encryption-key failures make values unreadable.
No automatic failover, paid WAF, backups/PITR or availability SLA is provisioned by
this repository.

## Retirement, governance, recovery and release gates

- Use [security/risk-register.json](security/risk-register.json) as the current
  risk and release record. Run `npm run risk:check` for structural validation and
  `npm run risk:report` for the deterministic CI artifact. Before allowing real
  secrets, run `npm run risk:release`; a valid register is not approval. Update a
  blocking gate only with its required evidence and owner approval. The current
  decision is **NO-GO**, with operational and independent-assurance gates open.
- Run **Retire legacy GitHub Pages** manually in Actions, or unpublish in Settings
  → Pages. The workflow deletes the old site instead of exporting the server app.
  Verify the old URL and nested routes return 404. No live retirement has been
  performed here. Review old exports/history separately and rotate any actually
  exposed credentials; do not rely on deleting a ZIP to revoke a credential.
- Enable private vulnerability reporting, code-owner review, branch protection,
  restricted Actions permissions, secret scanning and administrator MFA in GitHub.
  CODEOWNERS/Dependabot/SHA pins exist in code; repository settings are not enabled
  by adding those files. CI runs Node and isolated Postgres tests plus an SBOM.
- HSTS now includes subdomains/preload eligibility. Ensure every custom-domain
  subdomain supports HTTPS before rollout. This does **not** submit the domain to
  the browser preload list. CSP reporting is untrusted, sanitized telemetry, not
  a vulnerability verdict; route it to your log collector and alert on patterns.
- Assign an incident/recovery owner and record approved RPO/RTO based on an actual
  restore drill. Back up database, migrations, configuration and **all** required
  key versions separately. Restore into an isolated project, verify counts/grants,
  decrypt a known synthetic canary, test denied cross-user access and record elapsed
  time/data loss. Verify provider plan backups/quotas; do not assume free PITR.
- Account takeover: disable membership, revoke app/provider sessions, preserve
  evidence, verify identity before resetting factors, inspect grants and rotate
  exposed downstream credentials. Restoring a DB backup can resurrect old session
  state: revoke all app/provider sessions and re-review memberships after restore.
- Encryption-key exposure: disable VAULT_ENABLED, restrict provider/operator access,
  preserve logs, rotate external credentials and root key, re-encrypt records and
  assess historical backups. Root-key rotation alone does not undo disclosure.
- Rollback: disable VAULT_ENABLED first. Keep approval/session checks and the schema;
  do not deploy old code that omits them or drop the encryption/audit tables.
- Release tests: separate users for all three roles; first-factor bootstrap and
  direct-provider enrollment bypass; strict missing/revoked/stale session denial;
  exact-origin/JSON/Fetch Metadata rejection on mutating APIs; TOTP recovery;
  password change/global sign-out across two sessions; denied cross-user
  read/replace/delete/grant; expiry/revocation; audit write failure; Redis
  outage/recovery; backup/key restore; SMTP delivery; alert receipt; production
  headers and legacy retirement. Obtain independent security review before
  allowing real customer secrets.
