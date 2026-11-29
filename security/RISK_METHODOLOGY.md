# Security risk methodology

Date: 2026-11-29. Status: working analysis; organizational risk acceptance is pending.

This directory implements STRIDE, PASTA, OCTAVE, FMEA and WSES as a repeatable
analysis and release-governance process. These names are **not runtime security
controls**, certifications, or proof that production is safe. Runtime controls
remain the authentication, authorization, encryption, CSRF, audit and
configuration controls referenced by the register.

## Source of truth and workflow

- [`risk-register.json`](risk-register.json) is the machine-readable source of
  truth for risks, threats, assets, scores, evidence, owners and release gates.
- [`scripts/security/risk-register.mjs`](../../scripts/security/risk-register.mjs)
  validates the register, recalculates scores and emits a deterministic report.
- [`tests/risk-register.test.mjs`](../../tests/risk-register.test.mjs) verifies the
  scoring formulas, validation rules and release-enforcement behavior.
- [`SYSTEM_FLAWS_AND_VULNERABILITIES_REPORT.md`](../SYSTEM_FLAWS_AND_VULNERABILITIES_REPORT.md)
  remains historical point-in-time evidence. Do not rewrite its original scores
  to make the current implementation appear safer.

Run the normal structural check with:

```sh
npm run risk:check
```

Generate a JSON evidence artifact for CI or review with:

```sh
npm run risk:report
```

Before enabling real-secret storage, run the blocking release decision:

```sh
npm run risk:release
```

A structural check may pass while real-secret release remains **NO-GO**. The
release command fails until every blocking gate is passed or has a valid,
explicit, unexpired acceptance where acceptance is permitted.

## PASTA implementation

PASTA is implemented as seven traceable stages in the register. Each stage has a
status, inputs, outputs, local evidence and open items.

| Stage | Required output | Current evidence |
| --- | --- | --- |
| 1. Define objectives | Confidentiality, integrity, availability and accountability objectives | This methodology, `README.md`, `VAULT_OPERATIONS.md` |
| 2. Define technical scope | Application, identity, database, browser, CI and external-service boundaries | `security/risk-register.json`, current architecture docs |
| 3. Decompose the application | Assets, trust boundaries, entry points and data flows | STRIDE element/threat records and OCTAVE asset profiles |
| 4. Analyze threats | Attacker goals and concrete abuse scenarios | STRIDE threat records linked to V-01–V-13 |
| 5. Analyze vulnerabilities | Weaknesses, missing controls and uncertain operational evidence | Risk records with evidence and confidence |
| 6. Model attacks | Non-destructive abuse paths and verification cases | Node/PostgreSQL tests; live attack simulation remains limited |
| 7. Analyze risk and impact | WSES/FMEA prioritization, treatment and release gates | Calculated scores, owners, due dates and release gates |

A PASTA stage is not complete merely because a document exists. Attack modeling
and operational stages remain partial until dedicated accounts, configured
services and production-like evidence are available.

## STRIDE implementation

STRIDE is applied to assets and trust boundaries. Every threat record names the
element, boundary, scenario, impacted risks, expected controls and verification.
The validator requires coverage of all six categories:

- **S**poofing
- **T**ampering
- **R**epudiation
- **I**nformation disclosure
- **D**enial of service
- **E**levation of privilege

Current trust boundaries include the untrusted browser, Next.js server/proxy,
Supabase Auth, PostgreSQL/RLS and private RPCs, Redis, audit destinations,
GitHub Actions and external platform administrators. Threats are hypotheses to
verify, not claims that an attack succeeded.

A new or changed route, action, RPC, table, dependency, secret flow or deployment
boundary requires an associated threat review before merge.

## OCTAVE implementation

OCTAVE is used as an asset- and organization-driven evaluation, not as a claim of
formal OCTAVE certification.

1. **Build asset-based threat profiles:** identify critical assets, sensitivity,
   business impact, accountable role and relevant threats.
2. **Identify technology vulnerabilities:** link asset threats to concrete
   controls, tests, operational gaps and V-01–V-13 risks.
3. **Develop the security strategy:** assign organizational priorities,
   treatment owners, target dates, evidence requirements and release gates.

The register contains asset profiles and organizational priorities. Generic role
owners are placeholders until named people accept accountability; that remains an
explicit governance gap.

## FMEA implementation

FMEA evaluates failure modes rather than attacker names. Each risk has one
current failure-mode record with:

- **S — Severity:** 1 negligible to 10 catastrophic.
- **O — Occurrence:** 1 remote to 10 frequent, based on the stated evidence.
- **D — Detection difficulty:** 1 readily detected to 10 unlikely to be detected.
- **RPN:** `S × O × D`, range 1–1000.

Current RPN bands are Critical `>=300`, High `200–299`, Medium `100–199`, Low
`<100`. Scores are estimates, not measured probabilities. A low RPN does not
waive a blocking release gate, and high-severity modes may receive a higher action
priority than their RPN alone suggests.

## Canonical WSES implementation

The baseline report's **Weighted Security Exposure Score** is the canonical model
for this repository:

```text
WSES = 100 × (0.35·I/10 + 0.30·E/10 + 0.20·X/10 + 0.15·(10−C)/10)
```

| Factor | Scale |
| --- | --- |
| **I — Impact** | 1 negligible to 10 catastrophic |
| **E — Exploitability** | 1 very difficult to 10 trivial |
| **X — Exposure** | 1 isolated to 10 public/all users |
| **C — Control strength** | 0 none to 10 strong and verified |

Bands are Critical `>=80`, High `>=60`, Medium `>=40`, Low `<40`. Scores are
rounded to one decimal place only for reporting; calculations use full precision.

An older formula in `SECURITY_APPLIED_PRINCIPLES.md` is superseded and must not be
mixed with this model. Inherent scores preserve the historical baseline; current
scores reflect the implemented code and known operational state. Neither score is
a certification or a substitute for judgment.

## Risk lifecycle and required fields

Every risk must have a stable ID, description, status, treatment, accountable
role, due date, confidence, linked assets and threats, linked controls, evidence,
current WSES factors, current FMEA factors, residual-risk statement and next
action.

Allowed statuses:

- `open`: no adequate treatment is implemented.
- `partial`: some treatment exists, but material code or operational work remains.
- `implemented`: the stated treatment is implemented and locally verified; live
  operational verification may still be listed separately.
- `accepted`: an authorized, documented, time-bounded risk acceptance exists.
- `closed`: treatment is complete and no material residual risk remains.

Allowed treatments are `mitigate`, `avoid`, `transfer` and `accept`.

Evidence must identify whether it is local code, a local test, documentation,
operational evidence or an external reference. Local evidence paths are checked
for existence. Operational claims cannot be marked verified solely because a
runbook or test fixture exists.

## Release gates

Real-secret release requires all blocking gates to be satisfied. A gate may be:

- `passed`: evidence demonstrates the requirement.
- `pending`: evidence or implementation is incomplete.
- `failed`: a requirement was tested and did not meet its criterion.
- `accepted`: the gate explicitly permits acceptance and has an approver,
  rationale and future expiry.

No current gate relies on acceptance. Critical data-plane, legacy exposure,
identity-proof, audit, backup and independent-review gates do not permit silent
acceptance. The current release decision is intentionally **NO-GO** until the
listed operational and independent-assurance work is complete.

## Review cadence and change triggers

Review the register at least quarterly and immediately after:

- a real-secret integration or `VAULT_ENABLED=true` rollout;
- an authentication, authorization, encryption, CSRF or audit design change;
- a new external dependency, route, API, RPC, table or trust boundary;
- a security incident, failed release gate or material operational change;
- a new critical/high dependency advisory or provider security-policy change.

Each review updates scores only when evidence changes, records the reviewer and
date, and retains superseded reports as dated evidence rather than rewriting
history.

## Boundaries

This process does not perform live penetration testing, verify provider account
settings, prove backup restoration, provision infrastructure, replace immutable
audit retention, or approve real-secret production use. Those items remain
explicit gates in the register.
