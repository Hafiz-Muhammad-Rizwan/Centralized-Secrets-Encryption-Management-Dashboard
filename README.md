# Vaultline

Next.js server application with Supabase email/password authentication, native
TOTP two-factor authentication, role checks, and a server-side encrypted vault. The
original role dashboards remain explicitly labelled simulations for metrics and
approval workflows. The two Activity 3 modules embedded in those dashboards —
**Secret Provisioning** and **Secrets Directory** — use the real PostgreSQL vault
when the backend is enabled; they do not fall back to sample secrets.

**New code is not a deployed or certified production vault.** Follow
[VAULT_OPERATIONS.md](VAULT_OPERATIONS.md) before deploying. Apply the membership
and security migrations before workspace access. Every protected request checks a
real session ID, authentication time and revocation cutoff; AAL2 access also
requires an administrator-approved factor. First-factor enrollment requires an
identity-verified, single-use administrator bootstrap token, not a password alone.

If `202611080003_module_backend.sql` was applied, the mandatory
`202611290001_authorization_remediation.sql` correction intentionally deactivates
all memberships, clears factor approvals and bootstrap tokens, revokes observed
sessions, expires grants and establishes an account-wide authentication cutoff.
An administrator must review and explicitly restore legitimate memberships and
factors. Old sessions cannot be trusted after containment.

The owner-selected encryption design uses built-in Node.js AES-256-GCM and a
server-only `ENCRYPTION_KEY` environment variable, with a fresh wrapped data key per
secret. No AWS/KMS subscription is used. Key backups and restricted environment
access are essential; this is not HSM-backed encryption. Real storage is disabled
unless `SECURITY_DATA_ENABLED=true` and `VAULT_ENABLED=true` are configured.

```sh
npm ci
cp .env.example .env.local   # fill in your Supabase URL + publishable key
npm run dev
npm run test:security
npm run risk:check
npx tsc --noEmit
npm run lint
npm run build
npm start
```

Apply `supabase/migrations/202611060001_workspace_members.sql` once in the
Supabase SQL Editor. Before enabling protected workspace access, apply
`202611070002_vault_security.sql`, `202611080003_module_backend.sql`, and then the
mandatory `202611290001_authorization_remediation.sql` correction in that order.
Then apply `202611290002_quota_concurrency.sql` and
`202611290003_access_requests.sql`; do not rerun already-applied migrations.
The correction contains the authorization regression in `202611080003`; complete
its administrator review/restoration procedure before signing users back in.
Explicitly assign each reviewed account a role (`team_lead`, `developer`, or
`security_analyst`). Real storage remains disabled unless
`SECURITY_DATA_ENABLED=true` and `VAULT_ENABLED=true` are configured.

Developers can submit durable access requests, and secret owners can record a
review followed by approval or rejection with an audited, time-limited grant.
Pending requests can be cancelled. This is an owner-controlled workflow, not a
two-person approval system; direct owner grant/revoke operations also remain.
See [SUPABASE_AUTH_SETUP.md](SUPABASE_AUTH_SETUP.md) and
[ACTIVITY_6_BACKEND_MODULES.md](ACTIVITY_6_BACKEND_MODULES.md).

CI additionally runs isolated PostgreSQL authorization tests, scans dependencies,
validates the security risk register, produces a risk-report artifact, and produces
an SBOM. Do not execute `tests/sql/` against a live project.

STRIDE, PASTA, OCTAVE, FMEA and WSES are implemented as a documented and
machine-validated risk-analysis process in [security/RISK_METHODOLOGY.md](security/RISK_METHODOLOGY.md),
not as runtime security controls. Run `npm run risk:check` for structural
validation, `npm run risk:report` for the deterministic JSON report, and
`npm run risk:release` before real-secret rollout. The current real-secret release
decision is **NO-GO** until the register's blocking operational and independent
assurance gates pass.

Vercel runs the Next.js server at the domain root; static export is unsupported.
Old `out/` directories/ZIPs may still exist locally or in history and must not be
redeployed. Replacing the build workflow did **not** remove an already-published
GitHub Pages site. Use the manual **Retire legacy GitHub Pages** workflow or
repository Settings → Pages, then verify the old URL and nested routes are gone.
Live retirement has not been performed by this implementation.

See [REMEDIATION_SUMMARY.md](REMEDIATION_SUMMARY.md) for V-01–V-13 status and verification,
[VAULT_OPERATIONS.md](VAULT_OPERATIONS.md) for migration/environment/recovery details,
and [SUPABASE_AUTH_SETUP.md](SUPABASE_AUTH_SETUP.md) for the original account setup.
The historical assessment remains in `SYSTEM_FLAWS_AND_VULNERABILITIES_REPORT.md`;
it is point-in-time evidence, not a statement about the newly implemented code.
