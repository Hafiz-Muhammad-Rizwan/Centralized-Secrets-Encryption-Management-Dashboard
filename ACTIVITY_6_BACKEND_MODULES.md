# Activity 6 Task 2 — Individual Backend Module Development & Integration

This document records the complete, database-backed implementation and integration of the two Activity 3 modules for Development Activity 6 Task 2. Both modules communicate with the same Supabase PostgreSQL database, share the same server-side cryptographic envelope architecture, enforce role-based access control, and handle success and error states without mock fallbacks.

---

## 1. Shared Backend Infrastructure

- **Database:** Supabase PostgreSQL instance, storing records in `vault_private.secrets` and audit trails in `vault_private.events`.
- **Database Migrations:**
  - `supabase/migrations/202611070002_vault_security.sql`: Core vault tables, RLS policies, session verification, and cryptographic RPCs.
  - `supabase/migrations/202611080003_module_backend.sql`: Metadata columns (`secret_type`, `environment`, `service`, `rotation_policy`), module-specific RPC functions (`vault_create_module`, `vault_list_modules`, `vault_rotate_module`).
  - `supabase/migrations/202611290001_authorization_remediation.sql`: Mandatory correction after `202611080003`; restores strict session/MFA approval guards and contains memberships, approvals, sessions and grants pending administrator review.
  - `supabase/migrations/202611290002_quota_concurrency.sql`: Serializes per-owner provisioning quota checks with transaction-scoped advisory locks.
  - `supabase/migrations/202611290003_access_requests.sql`: Durable developer requests, owner review/decision, pending-request cancellation, active-grant listing and transactional audit events.
- **Cryptographic Envelope:** Node.js AES-256-GCM envelope encryption (`src/lib/vault/crypto.ts`). Root key stored exclusively in server environment variable `ENCRYPTION_KEY`.
- **Authorization & Security:** Supabase Auth session with a strictly validated session ID/authentication time and approved AAL2 (TOTP) factor, forced Row Level Security (RLS), role validation (`team_lead` required for creation, rotation, and deletion), exact-origin/JSON/Fetch Metadata checks on mutating APIs, and parameterized SQL / PLpgSQL stored procedures preventing SQL injection.

---

## 2. Module 1: Secret Provisioning Module

- **Responsible Member:** Hafiz Muhammad Rizwan
- **Frontend Component:** `src/components/SecretProvisioningModule.tsx`

### Operations Implemented:
1. **Insert / Submit Operation:**
   - **Server Action:** `provisionSecret(input)` in `src/app/provision-secret/actions.ts`
   - **REST API Endpoint:** `POST /api/provision-secret`
   - **Server Logic:** `provisionModuleSecret(input)` in `src/lib/vault/modules.ts`
   - **Database RPC:** `public.vault_create_module(uuid, text, jsonb, text, text, text, text)`
   - **Workflow:**
     1. Client validates identifier (`^[a-z0-9_-]{3,50}$`), payload bounds, environment (`PROD`/`STAGING`/`DEV`), classification, service, and checks against script injection.
     2. Server re-validates all parameters, checks `team_lead` role, verifies MFA session, enforces rate limits, and generates a random UUID.
     3. Plaintext payload is envelope-encrypted with AES-256-GCM before database insertion.
     4. Database RPC validates envelope schema, metadata constraints, and user quota (< 100 secrets) before transactional insert into `vault_private.secrets` and append to `vault_private.events`.
     5. Frontend displays immediate success feedback with the generated database ID, version, and encrypted confirmation toast.

2. **Retrieve Stored Data Operation:**
   - **Server Action:** `getRecentProvisions(limit)` in `src/app/provision-secret/actions.ts`
   - **REST API Endpoint:** `GET /api/provision-secret`
   - **Server Logic:** `getRecentModuleSecrets(limit)` in `src/lib/vault/modules.ts`
   - **Database RPC:** `public.vault_list_modules()` filtered by caller ownership
   - **Workflow:**
     1. On mount and after each successful provisioning, component queries the backend for the user's stored secrets.
     2. Database records are fetched and rendered under "Database Vault Stored Secrets" card with live reload capability.
     3. Successful responses display database record names, environment tags, version numbers, services, and timestamps.
     4. Unsuccessful responses or network outages render informative inline error messages.

---

## 3. Module 2: Secrets Directory & Audit Explorer

- **Responsible Member:** Zaid Hassan
- **Frontend Component:** `src/components/SecretsDirectoryModule.tsx`

### Operations Implemented:
1. **Retrieve Stored Data Operation:**
   - **Server Actions:**
     - `listSecrets()`: retrieves visible records via `vault_list_modules()`.
     - `revealSecret(id)`: retrieves decrypted payload on demand via `vault_read(id)`.
   - **REST API Endpoint:** `GET /api/secrets-directory`
   - **Database RPCs:** `public.vault_list_modules()`, `public.vault_read(uuid)`
   - **Workflow:**
     1. On mount, `listSecrets` queries the PostgreSQL database for all secrets owned by or granted to the user. Plaintext/ciphertext is never exposed in the list endpoint.
     2. Table renders stored metadata (name, classification, environment, service, version, update date, audit access count).
     3. Clicking "Inspect" opens a modal. Clicking "Reveal Payload" calls `revealSecret(id)`, which logs an authorized read event to `vault_private.events` before decrypting and starting a 10-second auto-mask countdown timer.

2. **Update / Rotate Operation:**
   - **Server Action:** `rotateSecret(id, version)` in `src/app/secrets-directory/actions.ts`
   - **REST API Endpoint:** `POST /api/secrets-directory`
   - **Server Logic:** `rotateModuleSecret(id, version)` in `src/lib/vault/modules.ts`
   - **Database RPC:** `public.vault_rotate_module(uuid, integer, jsonb)`
   - **Workflow:**
     1. Team lead triggers "Rotate Secret Now".
     2. Server verifies caller ownership, fetches the existing envelope, decrypts, and re-encrypts with a brand new data key.
     3. Stored procedure enforces optimistic concurrency via `expected_version`, increments version, updates `updated_at`, and logs `'secret_rotated'`.
     4. Directory reloads automatically to reflect the new version number and timestamp.

3. **Delete Operation:**
   - **Server Action:** `deleteSecret(id)` in `src/app/secrets-directory/actions.ts`
   - **REST API Endpoint:** `DELETE /api/secrets-directory`
   - **Server Logic:** `deleteModuleSecret(id)` in `src/lib/vault/modules.ts`
   - **Database RPC:** `public.vault_delete(uuid)`
   - **Workflow:**
     1. Team lead clicks "Delete" in the inspection modal with confirmation protection.
     2. Server verifies caller ownership and role, calling `public.vault_delete`.
     3. Record is deleted from `vault_private.secrets`, and a `'secret_deleted'` event is durably recorded in `vault_private.events`.
     4. Directory modal closes and table refreshes immediately.

### Durable access-request and review workflow

- `src/lib/vault/access-requests.ts` revalidates the authenticated AAL2 session,
  active membership, approved factor, role and per-operation rate limit before
  calling narrowly granted PostgreSQL RPCs.
- Developers can create and cancel their own pending requests and inspect their
  own history/active grants. Requestable records expose only ciphertext-free
  metadata and indicate whether an active grant already exists.
- Only the owning team lead can list requests for a secret, record a review or
  approve/reject it. Approval is rejected until a durable review exists, and its
  TTL cannot exceed the requested TTL.
- Approval delegates grant issuance to `public.vault_grant`; rejection, expiry
  and cancellation cannot create access. Request creation, review, decision,
  grant issuance and corresponding audit writes share database transactions.
- Audit failure rolls back both the request state change and any issued grant.
  The workflow is a real single-owner operation, not a toast-only placeholder or
  a two-person approval control.

---

## 4. Endpoints & Request-Handling Summary

| Module | Action / Route | HTTP Method | Operation Type | Database Target |
| :--- | :--- | :--- | :--- | :--- |
| **Module 1** (Hafiz Muhammad Rizwan) | `provisionSecret` / `/api/provision-secret` | `POST` | Insert / Submit | `vault_create_module` RPC |
| **Module 1** (Hafiz Muhammad Rizwan) | `getRecentProvisions` / `/api/provision-secret` | `GET` | Retrieve Stored Data | `vault_list_modules` RPC |
| **Module 2** (Zaid Hassan) | `listSecrets` / `/api/secrets-directory` | `GET` | Retrieve Stored Data | `vault_list_modules` RPC |
| **Module 2** (Zaid Hassan) | `revealSecret` | `POST` | Retrieve / Decrypt | `vault_read` RPC |
| **Module 2** (Zaid Hassan) | `rotateSecret` / `/api/secrets-directory` | `POST` | Update / Re-encrypt | `vault_rotate_module` RPC |
| **Module 2** (Zaid Hassan) | `deleteSecret` / `/api/secrets-directory` | `DELETE` | Delete Record | `vault_delete` RPC |

The supporting access workflow is exposed through authenticated Server Actions
in `src/app/access-requests/actions.ts`: `loadAccessRequests`,
`loadActiveGrants`, `loadRequestableSecrets`, `submitAccessRequest`,
`recordAccessReview`, `recordAccessDecision` and `cancelPendingAccessRequest`.
They call the corresponding `public.vault_*_access_request*` and
`public.vault_list_my_grants` RPCs; there is no separate public REST endpoint.

Authenticated `POST`/`DELETE` Route Handlers require the exact configured
`APP_ORIGIN`, reject cross-site Fetch Metadata, and require
`Content-Type: application/json` for JSON bodies. Missing/unsafe origin
configuration fails closed. Server Actions retain Next.js Origin/Host protection.

---

## 5. Verification & Testing

All security tests, TypeScript compilation, and Next.js production builds execute cleanly:

```sh
# Run security, module and risk-methodology tests (86 passing tests)
npm run test:security

# Run durable workflow component interaction tests (23 passing tests)
npm run test:components

# Typecheck
npx tsc --noEmit

# Lint
npm run lint

# Production build
npm run build
```

Risk-governance validation is separate from runtime module tests:

```sh
npm run risk:check
npm run risk:report
# Expected to exit 2 while real-secret release gates remain unresolved
npm run risk:release
```

Database security tests in `tests/sql/vault-security.sql` verify:
- Parameterized metadata insertion (`vault_create_module`).
- Metadata persistence in `vault_private.secrets`.
- Valid listing without ciphertext leakage (`vault_list_modules`).
- Optimistic version increment on rotation (`vault_rotate_module`).
- Rejection of invalid environments, unauthenticated access, and cross-owner mutations.
- Owner-only permanent deletion with audit logging (`vault_delete`).
- Durable access-request creation, owner-only review and decision, TTL caps,
  grant expiry, cancellation, duplicate/state-transition denial and audit-write
  rollback (`202611290003_access_requests.sql`).
- Per-owner quota boundaries and transaction-scoped advisory-lock presence
  (`202611290002_quota_concurrency.sql`).
