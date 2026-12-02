"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "@/app/login/actions";
import { motion, useReducedMotion } from "motion/react";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  ClipboardCheck,
  Clock,
  KeyRound,
  LayoutGrid,
  Lock,
  LockKeyhole,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings2,
  Shield,
  ShieldCheck,
  Users,
  UsersRound,
  X,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import SecretProvisioningModule from "./SecretProvisioningModule";
import SecretsDirectoryModule from "./SecretsDirectoryModule";
import { listSecrets, rotateSecret } from "@/app/secrets-directory/actions";
import {
  loadAccessRequests,
  loadActiveGrants,
  type AccessRequest,
  type ActiveGrant,
} from "@/app/access-requests/actions";
import {
  loadWorkspaceMembers,
  loadSecurityEvents,
  revokeAllWorkspaceSessions,
  type WorkspaceMember,
  type SecurityEventRow,
} from "@/app/workspace/actions";
import {
  ApprovalQueuePage,
  MyActiveLeasesPage,
  RequestAccessPage,
  RequestHistoryPage,
} from "./AccessWorkflowPages";
import type { ModuleSecretRow } from "@/lib/vault/modules";
import { auditAndCleanBrowserStorage } from "@/lib/security/secure-coding";

const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};

function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="panel" style={{ padding: "28px", textAlign: "center", color: "var(--muted)", fontSize: "13px" }}>{children}</div>;
}

export type WorkspaceRole = "Team Lead" | "Developer" | "Security Analyst";

/* ═══════════════════════════════════════════════════════════════
   DATA
   ═══════════════════════════════════════════════════════════════ */

const roleContent = {
  "Team Lead": {
    eyebrow: "Team lead workspace",
    title: "Command the access queue.",
    description: "Review requests, govern secret ownership, and keep delivery moving without widening access.",
    primary: "Review approval queue",
  },
  Developer: {
    eyebrow: "Developer workspace",
    title: "Access, with intent.",
    description: "Only the short-lived credentials you need, scoped to the work in front of you.",
    primary: "Request secret access",
  },
  "Security Analyst": {
    eyebrow: "Security analyst workspace",
    title: "See every access signal.",
    description: "Investigate anomalies, audit the trail, and revoke risk before it becomes an incident.",
    primary: "Open audit trail",
  },
} as const;

type NavItem = { label: string; icon: LucideIcon; count?: string; danger?: boolean };

const navByRole: Record<WorkspaceRole, NavItem[]> = {
  "Team Lead": [
    { label: "Overview", icon: LayoutGrid },
    { label: "Approval queue", icon: ClipboardCheck },
    { label: "Provision secret", icon: Plus },
    { label: "Secrets inventory", icon: Server },
    { label: "Rotation schedules", icon: RefreshCw },
    { label: "Team directory", icon: Users },
  ],
  Developer: [
    { label: "Overview", icon: LayoutGrid },
    { label: "My active leases", icon: KeyRound },
    { label: "Secrets inventory", icon: Server },
    { label: "Request access", icon: Plus },
    { label: "Request history", icon: Clock },
    { label: "Security posture", icon: ShieldCheck },
  ],
  "Security Analyst": [
    { label: "Overview", icon: LayoutGrid },
    { label: "Audit trail", icon: Activity },
    { label: "Anomaly center", icon: AlertTriangle },
    { label: "Kill switch", icon: Zap, danger: true },
    { label: "Incident history", icon: Shield },
  ],
};

/* ═══════════════════════════════════════════════════════════════
   BRAND
   ═══════════════════════════════════════════════════════════════ */

function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark"><LockKeyhole size={16} /></div>
      <span>vaultline</span>
      <span className="brand-dot">.</span>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: TEAM LEAD — ROTATION SCHEDULES
   ═══════════════════════════════════════════════════════════════ */

const ROTATION_DAYS: Record<string, number> = { "30 Days": 30, "60 Days": 60, "90 Days": 90, "180 Days": 180 };

function RotationSchedulesPage({ userId, canProvision, onToast, refreshKey }: {
  userId: string;
  canProvision: boolean;
  onToast: (message: string) => void;
  refreshKey: number;
}) {
  const [secrets, setSecrets] = useState<ModuleSecretRow[]>([]);
  const [now, setNow] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rotatingId, setRotatingId] = useState("");

  useEffect(() => {
    let active = true;
    listSecrets()
      .then((result) => {
        if (!active) return;
        setLoading(false);
        setNow(Date.now());
        if (result.error || !result.data) { setError(result.error || "Unable to load secrets."); setSecrets([]); return; }
        setError("");
        setSecrets(result.data);
      })
      .catch(() => { if (active) { setLoading(false); setError("Unable to load secrets."); setSecrets([]); } });
    return () => { active = false; };
  }, [refreshKey]);

  const rows = secrets.map((secret) => {
    const policyDays = ROTATION_DAYS[secret.rotation_policy] ?? 30;
    const last = new Date(secret.updated_at).getTime();
    const dueAt = last + policyDays * 86_400_000;
    const overdue = dueAt <= now;
    const dueSoon = !overdue && now > 0 && dueAt - now <= policyDays * 86_400_000 * 0.25;
    return { secret, dueAt, status: overdue ? "overdue" : dueSoon ? "due" : "ok" };
  });
  const overdueCount = rows.filter((r) => r.status === "overdue").length;
  const dueCount = rows.filter((r) => r.status === "due").length;

  const rotate = async (secret: (typeof rows)[number]["secret"]) => {
    setRotatingId(secret.id);
    try {
      const result = await rotateSecret(secret.id, secret.version);
      onToast(result.error || result.message || "Rotation attempted.");
    } catch {
      onToast("Unable to rotate this secret.");
    } finally {
      setRotatingId("");
    }
  };

  return (
    <div className="sub-page">
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Rotation schedules</div>
        <h2>Secret rotation management</h2>
        <p>Live rotation posture from vault records. Rotation re-encrypts the stored value with a fresh data key; it does not change the credential at its external provider.</p>
      </div>

      {error && <div className="modal-note" role="alert"><X size={16} /><span>{error}</span></div>}

      <div className="stats-row">
        <div className="stat-card accent">
          <div className="stat-label">Tracked secrets</div>
          <div className="stat-value">{secrets.length}</div>
          <div className="stat-sub">Records visible to you</div>
        </div>
        <div className="stat-card amber-accent">
          <div className="stat-label">Due within 25%</div>
          <div className="stat-value" style={{ color: "var(--amber)" }}>{dueCount}</div>
          <div className="stat-sub">Approaching rotation window</div>
        </div>
        <div className="stat-card crimson-accent">
          <div className="stat-label">Overdue</div>
          <div className="stat-value" style={{ color: "var(--crimson)" }}>{overdueCount}</div>
          <div className="stat-sub">Past rotation policy</div>
        </div>
      </div>

      {loading ? <EmptyState>Loading vault records…</EmptyState> : rows.length === 0 ? <EmptyState>No secrets are visible to your account.</EmptyState> : (
        <div className="data-table">
          {rows.map(({ secret, dueAt, status }) => (
            <div className="rotation-item" key={secret.id}>
              <div className={`rotation-icon ${status}`}>
                <RefreshCw size={16} />
              </div>
              <div className="rotation-body">
                <strong>{secret.name}</strong>
                <span>{secret.rotation_policy} policy · {secret.environment} · Last rotated {formatDate(secret.updated_at)}</span>
              </div>
              <span style={{ color: "var(--muted)", fontSize: "11px", minWidth: "140px", textAlign: "right" }}>
                {status === "overdue" ? `Overdue since ${formatDate(new Date(dueAt).toISOString())}` : `Due ${formatDate(new Date(dueAt).toISOString())}`}
              </span>
              <span className={`rotation-status ${status}`}>
                {status === "ok" ? "On schedule" : status === "due" ? "Due soon" : "Overdue"}
              </span>
              {canProvision && secret.owner_id === userId && (
                <button className="outline-button" disabled={rotatingId === secret.id} onClick={() => void rotate(secret)}>
                  {rotatingId === secret.id ? "Rotating…" : "Rotate now"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <p style={{ color: "var(--dim)", fontSize: "11px", marginTop: "12px" }}>
        Policy lengths: {Object.keys(ROTATION_DAYS).join(", ")}. Schedules are derived from each secret&rsquo;s rotation-policy metadata and last update; there is no background scheduler.
      </p>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: TEAM LEAD — TEAM DIRECTORY
   ═══════════════════════════════════════════════════════════════ */

function TeamDirectoryPage({ refreshKey }: { refreshKey: number }) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    loadWorkspaceMembers()
      .then((result) => {
        if (!active) return;
        setLoading(false);
        if (result.error || !result.data) { setError(result.error || "Unable to load the team directory."); setMembers([]); return; }
        setError("");
        setMembers(result.data);
      })
      .catch(() => { if (active) { setLoading(false); setError("Unable to load the team directory."); setMembers([]); } });
    return () => { active = false; };
  }, [refreshKey]);

  const activeCount = members.filter((m) => m.active).length;
  const roleCounts = members.reduce<Record<string, number>>((acc, m) => {
    acc[m.role] = (acc[m.role] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="sub-page">
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Team directory</div>
        <h2>Workspace members</h2>
        <p>Live membership roles from the database. Role changes are made by an administrator in SQL; this page is read-only.</p>
      </div>

      {error && <div className="modal-note" role="alert"><X size={16} /><span>{error}</span></div>}

      <div className="stats-row">
        <div className="stat-card accent">
          <div className="stat-label">Members</div>
          <div className="stat-value">{members.length}</div>
          <div className="stat-sub">{activeCount} active</div>
        </div>
        <div className="stat-card blue-accent">
          <div className="stat-label">Team leads</div>
          <div className="stat-value" style={{ color: "var(--blue)" }}>{roleCounts.team_lead ?? 0}</div>
          <div className="stat-sub">Can provision and approve</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Developers</div>
          <div className="stat-value">{roleCounts.developer ?? 0}</div>
          <div className="stat-sub">Request secret access</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Security analysts</div>
          <div className="stat-value">{roleCounts.security_analyst ?? 0}</div>
          <div className="stat-sub">Audit and incident response</div>
        </div>
      </div>

      {loading ? <EmptyState>Loading members…</EmptyState> : members.length === 0 ? <EmptyState>No workspace members found.</EmptyState> : (
        <div className="data-table">
          <div className="data-table-head cols-4"><span>Member</span><span>Role</span><span>Status</span><span>Joined</span></div>
          {members.map((m) => (
            <div className="data-table-row cols-4" key={m.userId}>
              <div><strong>{m.email || m.userId.slice(0, 8)}</strong><span style={{ color: "var(--dim)", fontSize: "10px", display: "block" }}>{m.userId.slice(0, 8)}</span></div>
              <span className={`env ${m.role === "team_lead" ? "amber" : m.role === "security_analyst" ? "blue" : "emerald"}`}>{m.role.replace("_", " ").toUpperCase()}</span>
              <span className={`status-pill ${m.active ? "approved" : "rejected"}`}>{m.active ? "Active" : "Inactive"}</span>
              <span>{formatDate(m.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: DEVELOPER — SECURITY POSTURE
   ═══════════════════════════════════════════════════════════════ */

function SecurityPosturePage({ onNavigate, refreshKey }: { onNavigate: (page: string) => void; refreshKey: number }) {
  const [grants, setGrants] = useState<ActiveGrant[]>([]);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [deniedEvents, setDeniedEvents] = useState(0);
  const [expiringSoon, setExpiringSoon] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([loadActiveGrants(), loadAccessRequests(), loadSecurityEvents()])
      .then(([grantResult, requestResult, eventResult]) => {
        if (!active) return;
        setLoading(false);
        if (grantResult.error || !grantResult.data || requestResult.error || !requestResult.data) {
          setError("Some security data could not be loaded.");
        } else {
          setError("");
          setGrants(grantResult.data);
          setRequests(requestResult.data);
          const cutoff = Date.now() + 60 * 60_000;
          setExpiringSoon(grantResult.data.filter((g) => new Date(g.expiresAt).getTime() <= cutoff).length);
        }
        if (!eventResult.error && eventResult.data) {
          setDeniedEvents(eventResult.data.filter((e) => /denied|limited|failed/i.test(e.event)).length);
        }
      })
      .catch(() => { if (active) { setLoading(false); setError("Some security data could not be loaded."); } });
    return () => { active = false; };
  }, [refreshKey]);

  const pendingRequests = requests.filter((r) => r.status === "pending").length;
  const approvedRequests = requests.filter((r) => r.status === "approved").length;

  return (
    <div className="sub-page">
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Security posture</div>
        <h2>Your security health</h2>
        <p>Live facts about your account: enforced sign-in checks, active grants, and recorded decisions.</p>
      </div>

      {error && <div className="modal-note" role="alert"><X size={16} /><span>{error}</span></div>}

      <div className="stats-row">
        <div className="stat-card accent">
          <div className="stat-label">Active grants</div>
          <div className="stat-value" style={{ color: "var(--emerald)" }}>{loading ? "…" : grants.length}</div>
          <div className="stat-sub">{expiringSoon} expire within 1 hour</div>
        </div>
        <div className="stat-card blue-accent">
          <div className="stat-label">MFA status</div>
          <div className="stat-value" style={{ color: "var(--blue)" }}>TOTP</div>
          <div className="stat-sub">Required and verified at every sign-in</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Recorded events</div>
          <div className="stat-value">{loading ? "…" : deniedEvents}</div>
          <div className="stat-sub">Denied or rate-limited actions on your account</div>
        </div>
      </div>

      <div className="settings-grid">
        <div className="setting-card">
          <div className="setting-icon emerald"><ShieldCheck size={20} /></div>
          <div className="setting-body">
            <strong>Multi-factor authentication</strong>
            <span>TOTP is mandatory for every workspace session; AAL2 is enforced server-side</span>
          </div>
          <div className="setting-action"><span className="env emerald">Enforced</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon emerald"><Lock size={20} /></div>
          <div className="setting-body">
            <strong>Plaintext handling</strong>
            <span>Secrets reveal to your browser for 10 seconds, then auto-mask; audit events record authorized reads</span>
          </div>
          <div className="setting-action"><span className="env emerald">Live</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon emerald"><Activity size={20} /></div>
          <div className="setting-body">
            <strong>Audit logging</strong>
            <span>Every vault and access action is recorded in the database event log</span>
          </div>
          <div className="setting-action"><a className="outline-button" href="/audit/">Open audit events</a></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon emerald"><RefreshCw size={20} /></div>
          <div className="setting-body">
            <strong>Grant expiry</strong>
            <span>Approved access expires automatically at the granted TTL; the database enforces it</span>
          </div>
          <div className="setting-action"><span className="env emerald">Enforced</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon amber"><Clock size={20} /></div>
          <div className="setting-body">
            <strong>Your access requests</strong>
            <span>{pendingRequests} pending · {approvedRequests} approved</span>
          </div>
          <div className="setting-action">
            <button className="outline-button" onClick={() => onNavigate("Request history")}>View history</button>
          </div>
        </div>
        <div className="setting-card">
          <div className="setting-icon blue"><KeyRound size={20} /></div>
          <div className="setting-body">
            <strong>Active leases</strong>
            <span>{grants.length} grant{grants.length === 1 ? "" : "s"} currently authorize reads for you</span>
          </div>
          <div className="setting-action">
            <button className="outline-button" onClick={() => onNavigate("My active leases")}>Review grants</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: SECURITY ANALYST — AUDIT TRAIL
   ═══════════════════════════════════════════════════════════════ */

const NOTICEABLE_EVENTS = new Set([
  "access_denied", "login_denied", "rate_limited", "mfa_denied",
  "logout_failed", "auth_unavailable", "workspace_sessions_revoked",
]);

const EVENT_LABELS: Record<string, string> = {
  access_denied: "Access denied",
  login_denied: "Sign-in denied",
  rate_limited: "Rate limited",
  mfa_denied: "MFA verification failed",
  logout_failed: "Sign-out failed",
  auth_unavailable: "Auth service unavailable",
  workspace_sessions_revoked: "All sessions revoked",
};

function eventSeverity(event: string): "high" | "medium" | "low" {
  if (event === "access_denied" || event === "login_denied" || event === "mfa_denied") return "high";
  if (event === "rate_limited" || event === "workspace_sessions_revoked") return "medium";
  return "low";
}

function AnomalyCenterPage({ onOpenAudit, refreshKey }: { onOpenAudit: () => void; refreshKey: number }) {
  const [events, setEvents] = useState<SecurityEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    loadSecurityEvents()
      .then((result) => {
        if (!active) return;
        setLoading(false);
        if (result.error || !result.data) { setError(result.error || "Unable to load security events."); setEvents([]); return; }
        setError("");
        setEvents(result.data.filter((e) => NOTICEABLE_EVENTS.has(e.event)));
      })
      .catch(() => { if (active) { setLoading(false); setError("Unable to load security events."); setEvents([]); } });
    return () => { active = false; };
  }, [refreshKey]);

  const high = events.filter((e) => eventSeverity(e.event) === "high").length;
  const medium = events.filter((e) => eventSeverity(e.event) === "medium").length;
  const low = events.filter((e) => eventSeverity(e.event) === "low").length;

  return (
    <div className="sub-page">
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Anomaly center</div>
        <h2>Recorded security signals</h2>
        <p>Denied, throttled, and failed security events from the database audit log — not automated anomaly detection.</p>
      </div>

      {error && <div className="modal-note" role="alert"><X size={16} /><span>{error}</span></div>}

      <div className="stats-row">
        <div className="stat-card crimson-accent">
          <div className="stat-label">High severity</div>
          <div className="stat-value" style={{ color: "var(--crimson)" }}>{high}</div>
          <div className="stat-sub">Denied access or failed MFA</div>
        </div>
        <div className="stat-card amber-accent">
          <div className="stat-label">Medium severity</div>
          <div className="stat-value" style={{ color: "var(--amber)" }}>{medium}</div>
          <div className="stat-sub">Rate limits and revocations</div>
        </div>
        <div className="stat-card blue-accent">
          <div className="stat-label">Low severity</div>
          <div className="stat-value" style={{ color: "var(--blue)" }}>{low}</div>
          <div className="stat-sub">Service and session events</div>
        </div>
      </div>

      {loading ? <EmptyState>Loading security events…</EmptyState> : events.length === 0 ? <EmptyState>No security signals recorded.</EmptyState> : (
        <div className="anomaly-cards">
          {events.map((e) => {
            const severity = eventSeverity(e.event);
            const Icon = severity === "high" ? AlertOctagon : severity === "medium" ? AlertTriangle : Activity;
            return (
              <div className={`anomaly-card ${severity}`} key={e.id}>
                <div className="anomaly-card-icon" style={{
                  color: severity === "high" ? "var(--crimson)" : severity === "medium" ? "var(--amber)" : "var(--blue)",
                  background: severity === "high" ? "rgba(248,113,113,.08)" : severity === "medium" ? "rgba(251,191,36,.08)" : "rgba(96,165,250,.08)",
                }}>
                  <Icon size={17} />
                </div>
                <div className="anomaly-card-body">
                  <strong>{EVENT_LABELS[e.event] ?? e.event}</strong>
                  <p>Recorded event <code>{e.event}</code>{e.objectId ? ` on object ${e.objectId.slice(0, 8)}` : ""}.</p>
                  <div className="anomaly-meta">
                    <span className={`severity-badge ${severity}`}>{severity.toUpperCase()}</span>
                    <span>{e.actor ? e.actor.slice(0, 8) : "system"}</span>
                    <span><Clock size={11} /> {formatDate(e.at)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ marginTop: "16px" }}>
        <button className="outline-button" onClick={onOpenAudit}><ArrowUpRight size={14} /> Open full audit trail</button>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: SECURITY ANALYST — KILL SWITCH
   ═══════════════════════════════════════════════════════════════ */

function KillSwitchPage({ onToast, refreshKey }: { onToast: (message: string) => void; refreshKey: number }) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [events, setEvents] = useState<SecurityEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([loadWorkspaceMembers(), loadSecurityEvents()])
      .then(([memberResult, eventResult]) => {
        if (!active) return;
        setLoading(false);
        if (memberResult.error || !memberResult.data) setError(memberResult.error || "Unable to load member counts.");
        else setMembers(memberResult.data);
        if (!eventResult.error && eventResult.data) setEvents(eventResult.data);
      })
      .catch(() => { if (active) { setLoading(false); setError("Unable to load workspace state."); } });
    return () => { active = false; };
  }, [refreshKey]);

  const activeMembers = members.filter((m) => m.active).length;
  const recentEvents = events.length;

  const revokeAll = async () => {
    setBusy(true);
    try {
      const result = await revokeAllWorkspaceSessions();
      onToast(result.error || result.message || "Session revocation attempted.");
      setConfirming(false);
    } catch {
      onToast("Unable to revoke sessions. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sub-page">
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Emergency response</div>
        <h2>Emergency session revocation</h2>
        <p>Forces every workspace member to sign in again and complete MFA. Secrets, grants, requests, and audit history are not deleted. You will be signed out too.</p>
      </div>

      {error && <div className="modal-note" role="alert"><X size={16} /><span>{error}</span></div>}

      <div className="panel" style={{ overflow: "visible" }}>
        <div className="kill-switch-container">
          <div className="kill-switch-btn" aria-disabled={busy} onClick={() => !busy && setConfirming(true)} role="button" tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" && !busy) setConfirming(true); }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
              <Zap size={36} />
              <span style={{ fontSize: "11px", letterSpacing: "2px" }}>REVOKE ALL SESSIONS</span>
            </div>
          </div>
          <h3 style={{ fontSize: "18px", fontWeight: 600, letterSpacing: "-.5px", marginBottom: "8px" }}>Force re-authentication</h3>
          <p className="kill-switch-status">Recorded state: <span style={{ color: "var(--emerald)" }}>{loading ? "Loading…" : `${activeMembers} active members · ${recentEvents} recorded events`}</span></p>
          <div className="kill-switch-note">
            <AlertTriangle size={15} />
            <span>This moves every account&rsquo;s authentication cutoff forward. Existing sessions fail authorization immediately; members must complete password + TOTP sign-in again. It does not revoke secret grants or delete data.</span>
          </div>
        </div>
      </div>

      {confirming && (
        <div className="modal-backdrop" onClick={() => !busy && setConfirming(false)}>
          <div className="request-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div><span className="eyebrow"><span className="eyebrow-line" />Emergency action</span><h2>Revoke all workspace sessions?</h2><p>{activeMembers} active members will be signed out and must complete MFA again.</p></div>
              <button className="close-button" aria-label="Close" onClick={() => setConfirming(false)} disabled={busy}><X size={18} /></button>
            </div>
            <div className="logout-actions">
              <button className="secondary-button" onClick={() => setConfirming(false)} disabled={busy}>Cancel</button>
              <button className="danger-button" onClick={() => void revokeAll()} disabled={busy}>{busy ? "Revoking…" : "Revoke all sessions"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: SECURITY ANALYST — INCIDENT HISTORY
   ═══════════════════════════════════════════════════════════════ */

function IncidentHistoryPage({ onOpenAudit, refreshKey }: { onOpenAudit: () => void; refreshKey: number }) {
  const [events, setEvents] = useState<SecurityEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    loadSecurityEvents()
      .then((result) => {
        if (!active) return;
        setLoading(false);
        if (result.error || !result.data) { setError(result.error || "Unable to load security events."); setEvents([]); return; }
        setError("");
        setEvents(result.data);
      })
      .catch(() => { if (active) { setLoading(false); setError("Unable to load security events."); setEvents([]); } });
    return () => { active = false; };
  }, [refreshKey]);

  const deniedCount = events.filter((e) => /denied|limited|failed/i.test(e.event)).length;

  return (
    <div className="sub-page">
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Incident history</div>
        <h2>Recorded security events</h2>
        <p>The most recent 100 database audit events visible to you. This is the recorded trail, not a ticketing system — there are no manually logged incidents.</p>
      </div>

      {error && <div className="modal-note" role="alert"><X size={16} /><span>{error}</span></div>}

      <div className="stats-row">
        <div className="stat-card accent">
          <div className="stat-label">Recorded events</div>
          <div className="stat-value">{events.length}</div>
          <div className="stat-sub">Most recent 100</div>
        </div>
        <div className="stat-card crimson-accent">
          <div className="stat-label">Denied / failed</div>
          <div className="stat-value" style={{ color: "var(--crimson)" }}>{deniedCount}</div>
          <div className="stat-sub">Access, login, or verification failures</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Coverage</div>
          <div className="stat-value" style={{ color: "var(--emerald)" }}>Analyst</div>
          <div className="stat-sub">You see events across the workspace</div>
        </div>
      </div>

      {loading ? <EmptyState>Loading security events…</EmptyState> : events.length === 0 ? <EmptyState>No security events recorded.</EmptyState> : (
        <div className="anomaly-cards">
          {events.map((e) => (
            <div className={`anomaly-card ${/denied|limited|failed/i.test(e.event) ? "high" : "low"}`} key={e.id}>
              <div className="anomaly-card-icon" style={{
                color: /denied|limited|failed/i.test(e.event) ? "var(--crimson)" : "var(--blue)",
                background: /denied|limited|failed/i.test(e.event) ? "rgba(248,113,113,.08)" : "rgba(96,165,250,.08)",
              }}>
                <Shield size={17} />
              </div>
              <div className="anomaly-card-body">
                <strong>{EVENT_LABELS[e.event] ?? e.event}</strong>
                <p><code>{e.event}</code>{e.objectId ? ` · object ${e.objectId.slice(0, 8)}` : ""}{e.subject ? ` · subject ${e.subject.slice(0, 8)}` : ""}</p>
                <div className="anomaly-meta">
                  <span className="env slate">{e.event}</span>
                  <span>{e.actor ? e.actor.slice(0, 8) : "system"}</span>
                  <span><Clock size={11} /> {formatDate(e.at)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: "16px" }}>
        <button className="outline-button" onClick={onOpenAudit}><ArrowUpRight size={14} /> Open full audit table</button>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: WORKSPACE SETTINGS (SHARED)
   ═══════════════════════════════════════════════════════════════ */

function WorkspaceSettingsPage() {
  return (
    <div className="sub-page">
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Settings</div>
        <h2>Workspace security posture</h2>
        <p>These are the controls actually enforced by the server. There are no workspace-level toggles in this application.</p>
      </div>

      <div className="settings-grid">
        <div className="setting-card">
          <div className="setting-icon emerald"><Shield size={20} /></div>
          <div className="setting-body">
            <strong>Multi-factor authentication</strong>
            <span>TOTP is mandatory; every workspace request requires an AAL2 session with an approved factor</span>
          </div>
          <div className="setting-action"><span className="env emerald">Enforced</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon blue"><Clock size={20} /></div>
          <div className="setting-body">
            <strong>Maximum grant TTL</strong>
            <span>Approved access grants expire automatically; the longest allowed TTL is 8 hours</span>
          </div>
          <div className="setting-action"><span className="env slate">480 min max</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon amber"><Lock size={20} /></div>
          <div className="setting-body">
            <strong>Encryption</strong>
            <span>Secrets use AES-256-GCM envelope encryption with a fresh wrapped data key per record</span>
          </div>
          <div className="setting-action"><span className="env emerald">Active</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon purple"><Activity size={20} /></div>
          <div className="setting-body">
            <strong>Audit logging</strong>
            <span>Vault and access actions are appended to the database event log; application users cannot edit records</span>
          </div>
          <div className="setting-action"><a className="outline-button" href="/audit/">Open audit events</a></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon emerald"><Bell size={20} /></div>
          <div className="setting-body">
            <strong>Rate limiting</strong>
            <span>Sign-in, MFA enrollment, and vault operations are throttled per account and per client</span>
          </div>
          <div className="setting-action"><span className="env emerald">Enforced</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon crimson"><Zap size={20} /></div>
          <div className="setting-body">
            <strong>Session control</strong>
            <span>Password, MFA, and session management live on your account page; security analysts can revoke all sessions</span>
          </div>
          <div className="setting-action"><a className="outline-button" href="/account/">Account security</a></div>
        </div>
      </div>
    </div>
  );
}

function AuditTrailRedirect({ onOpenAudit }: { onOpenAudit: () => void }) {
  useEffect(() => { onOpenAudit(); }, [onOpenAudit]);
  return <EmptyState>Opening recorded audit events…</EmptyState>;
}

/* ═══════════════════════════════════════════════════════════════
   OVERVIEW PAGE CONTENT (PER ROLE)
   ═══════════════════════════════════════════════════════════════ */

type OverviewRow = {
  title: string;
  owner: string;
  stage: string;
  context: string;
  status: string;
  action: string;
};

function OverviewContent({ role, content, onAction, onNavigate, onOpenAudit, liveVaultCount, refreshKey }: {
  role: WorkspaceRole;
  content: typeof roleContent[WorkspaceRole];
  onAction: () => void;
  onNavigate: (page: string) => void;
  onOpenAudit: () => void;
  liveVaultCount?: number | null;
  refreshKey: number;
}) {
  const [stats, setStats] = useState<{ label: string; value: string; foot: string; tone: string }[]>([]);
  const [rows, setRows] = useState<OverviewRow[]>([]);
  const [sideStats, setSideStats] = useState<{ label: string; value: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      let loadFailed = false;
      try {
        if (role === "Team Lead") {
          const [reqResult, secretResult, memberResult] = await Promise.all([
            loadAccessRequests(), listSecrets(), loadWorkspaceMembers(),
          ]);
          if (!active) return;
          const requests = reqResult.data ?? [];
          const secrets = secretResult.data ?? [];
          const members = memberResult.data ?? [];
          loadFailed = !reqResult.data || !secretResult.data || !memberResult.data;
          const pending = requests.filter((r) => r.status === "pending");
          const approved = requests.filter((r) => r.status === "approved").length;
          const rejected = requests.filter((r) => r.status === "rejected").length;
          setStats([
            { label: "Pending approvals", value: String(pending.length), foot: "Awaiting your decision", tone: "amber" },
            { label: "Vault records", value: String(secrets.length), foot: "Secrets visible to you", tone: "emerald" },
            { label: "Team members", value: String(members.length), foot: `${members.filter((m) => m.active).length} active`, tone: "blue" },
            { label: "Decided requests", value: String(approved + rejected), foot: `${approved} approved · ${rejected} rejected`, tone: "purple" },
          ]);
          setRows((pending.length ? pending : requests).slice(0, 5).map((r) => ({
            title: r.secretName,
            owner: r.requesterId.slice(0, 8),
            stage: r.environment,
            context: r.purpose,
            status: r.status,
            action: "Approval queue",
          })));
          setSideStats([
            { label: "Pending decisions", value: String(pending.length) },
            { label: "Active members", value: String(members.filter((m) => m.active).length) },
            { label: "Secrets in vault", value: String(secrets.length) },
          ]);
        } else if (role === "Developer") {
          const [grantResult, requestResult, secretResult] = await Promise.all([
            loadActiveGrants(), loadAccessRequests(), listSecrets(),
          ]);
          if (!active) return;
          const grants = grantResult.data ?? [];
          const requests = requestResult.data ?? [];
          const secrets = secretResult.data ?? [];
          loadFailed = !grantResult.data || !requestResult.data || !secretResult.data;
          const pending = requests.filter((r) => r.status === "pending").length;
          const expiring = grants.filter((g) => new Date(g.expiresAt).getTime() - Date.now() <= 60 * 60_000).length;
          setStats([
            { label: "Active leases", value: String(grants.length), foot: `${expiring} expire within 1 hour`, tone: "emerald" },
            { label: "Vault records", value: String(secrets.length), foot: "Secrets you can read", tone: "blue" },
            { label: "Pending requests", value: String(pending), foot: "Awaiting owner decision", tone: "amber" },
            { label: "Total requests", value: String(requests.length), foot: "Your recorded requests", tone: "purple" },
          ]);
          setRows(grants.slice(0, 5).map((g) => ({
            title: g.secretName,
            owner: g.service || "—",
            stage: g.environment,
            context: `Expires ${formatDate(g.expiresAt)}`,
            status: "active",
            action: "My active leases",
          })));
          setSideStats([
            { label: "Active grants", value: String(grants.length) },
            { label: "Expiring ≤ 1h", value: String(expiring) },
            { label: "Pending requests", value: String(pending) },
          ]);
        } else {
          const [eventResult, memberResult] = await Promise.all([
            loadSecurityEvents(), loadWorkspaceMembers(),
          ]);
          if (!active) return;
          const events = eventResult.data ?? [];
          const members = memberResult.data ?? [];
          loadFailed = !eventResult.data || !memberResult.data;
          const denied = events.filter((e) => /denied|limited|failed/i.test(e.event)).length;
          setStats([
            { label: "Recorded events", value: String(events.length), foot: "Most recent 100", tone: "blue" },
            { label: "Denied / failed", value: String(denied), foot: "Access, login, MFA failures", tone: "crimson" },
            { label: "Workspace members", value: String(members.length), foot: `${members.filter((m) => m.active).length} active`, tone: "emerald" },
            { label: "Event coverage", value: "Full", foot: "You see all workspace events", tone: "purple" },
          ]);
          setRows(events.filter((e) => NOTICEABLE_EVENTS.has(e.event)).slice(0, 5).map((e) => ({
            title: EVENT_LABELS[e.event] ?? e.event,
            owner: e.actor ? e.actor.slice(0, 8) : "system",
            stage: eventSeverity(e.event).toUpperCase(),
            context: formatDate(e.at),
            status: e.event,
            action: "Audit trail",
          })));
          setSideStats([
            { label: "Recorded events", value: String(events.length) },
            { label: "Denied / failed", value: String(denied) },
            { label: "Active members", value: String(members.filter((m) => m.active).length) },
          ]);
        }
        if (active) {
          setError(loadFailed ? "Some live data could not be loaded." : "");
          setLoading(false);
        }
      } catch {
        if (active) { setError("Some live data could not be loaded."); setLoading(false); }
      }
    })();
    return () => { active = false; };
  }, [role, refreshKey]);

  const rowAction = (row: OverviewRow) => {
    if (row.action === "Audit trail") onOpenAudit();
    else onNavigate(row.action);
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" />{content.eyebrow}</div>
          <h1>{content.title} <span className="wave">✦</span></h1>
          <p>{content.description}</p>
        </div>
        <button className="primary-button" onClick={onAction}>
          <Plus size={16} /> {content.primary}
        </button>
      </div>

      {error && <div className="modal-note" role="alert"><X size={16} /><span>{error} Showing whatever data could be loaded.</span></div>}

      <div className="metric-grid">
        {stats.map((stat, index) => (
          <div className={`metric-card ${index === 0 ? "primary-metric" : ""}`} key={stat.label}>
            <div className="metric-top">
              <span>{stat.label}</span>
              <div className={`metric-icon ${stat.tone}`}>
                {role === "Security Analyst" && stat.tone === "crimson" ? <AlertOctagon size={16} /> :
                  role === "Team Lead" && index === 0 ? <UsersRound size={16} /> :
                    <KeyRound size={16} />}
              </div>
            </div>
            <strong>{loading ? "…" : stat.value}</strong>
            <div className="metric-foot">
              <span className={stat.tone === "amber" || stat.tone === "crimson" ? "amber-text" : "up"}>{stat.foot}</span>
              <span>live</span>
            </div>
          </div>
        ))}
      </div>

      {/* ── PARALLEL MODULES SPOTLIGHT (ACTIVITY 3 / 6) ── */}
      <div style={{ display: "grid", gridTemplateColumns: role === "Team Lead" ? "1fr 1fr" : "1fr", gap: "16px", marginBottom: "20px" }}>
        {role === "Team Lead" && (
          <div
            style={{
              background: "linear-gradient(165deg, rgba(52,211,153,0.10), rgba(255,255,255,0.95))",
              border: "1px solid rgba(52,211,153,0.25)",
              borderRadius: "var(--radius-lg)",
              padding: "20px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: "14px",
            }}
          >
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                <span className="env emerald" style={{ fontSize: "10.5px" }}>MODULE 1</span>
                <span style={{ fontSize: "11px", color: "var(--muted)" }}>Hafiz Muhammad Rizwan</span>
              </div>
              <strong style={{ fontSize: "15px", display: "block", color: "var(--text)" }}>Secret Provisioning &amp; Vault</strong>
              <p style={{ fontSize: "12.5px", color: "var(--muted)", margin: "4px 0 0" }}>
                Validate, encrypt, and insert secrets into PostgreSQL through a role-gated server action with metadata persistence.
              </p>
              {typeof liveVaultCount === "number" && (
                <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "11px", color: "var(--emerald)", background: "rgba(52,211,153,0.12)", padding: "2px 8px", borderRadius: "var(--radius)", marginTop: "8px" }}>
                  <Server size={12} />
                  <span>Vault connected • Ready to provision</span>
                </div>
              )}
            </div>
            <button
              onClick={() => onNavigate("Provision Secret")}
              className="filter-button"
              style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: "6px", color: "var(--emerald)", borderColor: "rgba(52,211,153,0.3)" }}
            >
              Launch Module 1 <ArrowUpRight size={14} />
            </button>
          </div>
        )}

        <div
          style={{
            background: "linear-gradient(165deg, rgba(96,165,250,0.10), rgba(255,255,255,0.95))",
            border: "1px solid rgba(96,165,250,0.25)",
            borderRadius: "var(--radius-lg)",
            padding: "20px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: "14px",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
              <span className="env blue" style={{ fontSize: "10.5px" }}>MODULE 2</span>
              <span style={{ fontSize: "11px", color: "var(--muted)" }}>Zaid Hassan</span>
            </div>
            <strong style={{ fontSize: "15px", display: "block", color: "var(--text)" }}>Secrets Directory &amp; Audit Explorer</strong>
            <p style={{ fontSize: "12.5px", color: "var(--muted)", margin: "4px 0 0" }}>
              Retrieve authorized database records, filter by environment and type, reveal plaintext on demand, and rotate encryption safely.
            </p>
            {typeof liveVaultCount === "number" && (
              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "11px", color: "var(--blue)", background: "rgba(96,165,250,0.12)", padding: "2px 8px", borderRadius: "var(--radius)", marginTop: "8px" }}>
                <Server size={12} />
                <span>{liveVaultCount} encrypted secrets in PostgreSQL vault</span>
              </div>
            )}
          </div>
          <button
            onClick={() => onNavigate("Secrets Directory")}
            className="filter-button"
            style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: "6px", color: "var(--blue)", borderColor: "rgba(96,165,250,0.3)" }}
          >
            Launch Module 2 <ArrowUpRight size={14} />
          </button>
        </div>
      </div>

      <div className="role-panels">
        <div className="panel role-table-panel">
          <div className="panel-header">
            <div>
              <h2>{role === "Team Lead" ? "Requests needing your decision" : role === "Security Analyst" ? "Priority signals" : "Your active leases"}</h2>
              <p>{role === "Team Lead" ? "Approve, reduce TTL, or reject in one move." : role === "Security Analyst" ? "Events that deserve a closer look." : "Approved access currently assigned to you."}</p>
            </div>
            <button className="text-button" onClick={() => role === "Security Analyst" ? onOpenAudit() : onNavigate(role === "Team Lead" ? "Approval queue" : "My active leases")}>
              View all <ArrowUpRight size={14} />
            </button>
          </div>
          <div className="role-table">
            <div className="role-table-head">
              <span>Resource / event</span>
              <span>Owner</span>
              <span>Stage</span>
              <span>Context</span>
              <span>Status</span>
            </div>
            {loading ? (
              <div className="role-table-row"><div><strong>Loading live records…</strong></div></div>
            ) : rows.length === 0 ? (
              <div className="role-table-row"><div><strong>No records yet</strong><span>Recorded data will appear here.</span></div></div>
            ) : rows.map((row) => (
              <div className="role-table-row" key={`${row.title}-${row.context}`}>
                <div>
                  <strong>{row.title}</strong>
                  <span>{row.status.replace(/_/g, " ")}</span>
                </div>
                <span>{row.owner}</span>
                <span className={`env ${row.stage === "PROD" || row.stage === "HIGH" ? "amber" : "emerald"}`}>{row.stage}</span>
                <span>{row.context}</span>
                <button
                  className={`status-pill ${row.status === "pending" ? "pending" : row.status === "active" ? "active" : row.status === "approved" ? "approved" : "rejected"}`}
                  onClick={() => rowAction(row)}
                >
                  {row.action === "Audit trail" ? "Investigate" : row.action === "Approval queue" ? "Review" : "Open"}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="panel role-side-panel">
          <div className="panel-header">
            <div>
              <h2>{role === "Security Analyst" ? "Recorded signals" : role === "Team Lead" ? "Live posture" : "Your access posture"}</h2>
              <p>Live counts from the database · refreshed with the page.</p>
            </div>
          </div>
          <div className="posture-items">
            {sideStats.map((item) => (
              <div key={item.label}>
                <span className="check-circle"><Check size={12} /></span>
                <span>{item.label}</span>
                <b>{loading ? "…" : item.value}</b>
              </div>
            ))}
            <div>
              <span className="check-circle"><ShieldCheck size={12} /></span>
              <span>MFA enforcement</span>
              <b>TOTP AAL2</b>
            </div>
          </div>
        </div>

        <div className="role-bottom-banner">
          <div>
            <span className="spark-icon"><ShieldCheck size={16} /></span>
            <div>
              <span className="eyebrow">Control plane status</span>
              <h2>Plaintext handling across your workspace.</h2>
            </div>
          </div>
          <span><span className="live-dot" /> Live database records</span>
        </div>
      </div>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════
   MAIN COMPONENT
   ═══════════════════════════════════════════════════════════════ */

export default function RoleWorkspace({ role, identity, userId, initialTab = "Overview" }: { role: WorkspaceRole; identity: string; userId: string; initialTab?: string }) {
  const content = roleContent[role];
  const reduceMotion = useReducedMotion();
  const router = useRouter();
  const [active, setActive] = useState(initialTab);
  const [requestedSecretId, setRequestedSecretId] = useState("");
  const [directoryRefreshKey, setDirectoryRefreshKey] = useState(0);
  const [liveVaultCount, setLiveVaultCount] = useState<number | null>(null);

  useEffect(() => {
    let activeEffect = true;
    listSecrets()
      .then((res) => {
        if (!activeEffect) return;
        if (res.data) setLiveVaultCount(res.data.length);
      })
      .catch(() => {});
    return () => {
      activeEffect = false;
    };
  }, [directoryRefreshKey]);

  const [toastMessage, setToastMessage] = useState("");
  const [showToast, setShowToast] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);

  const handleLogout = async () => {
    try {
      // Clear temporary interface state and browser storage before local sign-out.
      setActive("Overview");
      setDirectoryRefreshKey(0);
      if (typeof window !== "undefined") {
        try {
          sessionStorage.clear();
          auditAndCleanBrowserStorage();
        } catch {}
      }
      const result = await signOut();
      if (result?.error) {
        triggerToast(result.error);
        router.replace("/login/");
      }
    } catch {
      triggerToast("Sign-out could not complete. Please try again.");
    }
  };

  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 3500);
  };

  const openAuditTrail = () => router.push("/audit/");

  const handlePrimaryAction = () => {
    if (role === "Developer") {
      setActive("Request access");
    } else if (role === "Team Lead") {
      setActive("Approval queue");
    } else {
      openAuditTrail();
    }
  };

  /* Render the active sub-page */
  function renderPage() {
    if (active === "Provision Secret" || active === "Provision secret") {
      if (role !== "Team Lead") {
        return (
          <div className="sub-page">
            <span className="simulation-badge">RESTRICTED</span>
            <h2>Team lead access required</h2>
            <p style={{ color: "var(--muted)", fontSize: "13.5px", maxWidth: "640px" }}>
              Secret provisioning is restricted to team leads by the database authorization policy. Your session can still view records you are authorized to read in the Secrets Directory.
            </p>
            <button
              className="filter-button"
              style={{ marginTop: "12px" }}
              onClick={() => setActive("Secrets Directory")}
            >
              Open Secrets Directory
            </button>
          </div>
        );
      }
      return (
        <SecretProvisioningModule
          onSecretAdded={() => setDirectoryRefreshKey((value) => value + 1)}
          onNavigateToDirectory={() => setActive("Secrets Directory")}
          onTriggerToast={(msg) => triggerToast(msg)}
        />
      );
    }

    if (active === "Secrets Directory" || active === "Secrets inventory" || active === "secrets directory") {
      return (
        <SecretsDirectoryModule
          refreshKey={directoryRefreshKey}
          canProvision={role === "Team Lead"}
          userId={userId}
          onNavigateToProvision={() => setActive("Provision Secret")}
          onTriggerToast={(msg) => triggerToast(msg)}
        />
      );
    }
    if (active === "Audit trail") return <AuditTrailRedirect onOpenAudit={openAuditTrail} />;

    /* Settings (shared) */
    if (active === "Workspace settings") return <WorkspaceSettingsPage />;

    /* Team Lead pages */
    if (role === "Team Lead") {
      switch (active) {
        case "Approval queue": return <ApprovalQueuePage onToast={triggerToast} onChanged={() => setDirectoryRefreshKey((value) => value + 1)} />;
        case "Rotation schedules": return <RotationSchedulesPage userId={userId} canProvision={role === "Team Lead"} onToast={triggerToast} refreshKey={directoryRefreshKey} />;
        case "Team directory": return <TeamDirectoryPage refreshKey={directoryRefreshKey} />;
      }
    }

    /* Developer pages */
    if (role === "Developer") {
      switch (active) {
        case "My active leases": return <MyActiveLeasesPage onOpenDirectory={() => setActive("Secrets Directory")} onRequestAccess={(secretId) => { setRequestedSecretId(secretId); setActive("Request access"); }} />;
        case "Request access": return <RequestAccessPage initialSecretId={requestedSecretId} onToast={triggerToast} onChanged={() => setDirectoryRefreshKey((value) => value + 1)} />;
        case "Request history": return <RequestHistoryPage onToast={triggerToast} onChanged={() => setDirectoryRefreshKey((value) => value + 1)} />;
        case "Security posture": return <SecurityPosturePage onNavigate={setActive} refreshKey={directoryRefreshKey} />;
      }
    }

    /* Security Analyst pages */
    if (role === "Security Analyst") {
      switch (active) {
        case "Anomaly center": return <AnomalyCenterPage onOpenAudit={openAuditTrail} refreshKey={directoryRefreshKey} />;
        case "Kill switch": return <KillSwitchPage onToast={triggerToast} refreshKey={directoryRefreshKey} />;
        case "Incident history": return <IncidentHistoryPage onOpenAudit={openAuditTrail} refreshKey={directoryRefreshKey} />;
      }
    }

    /* Overview (default) */
    return <OverviewContent role={role} content={content} onAction={handlePrimaryAction} onNavigate={setActive} onOpenAudit={openAuditTrail} liveVaultCount={liveVaultCount} refreshKey={directoryRefreshKey} />;
  }

  return (
    <motion.main
      className={`role-shell role-${role.toLowerCase().replace(" ", "-")}`}
      initial={reduceMotion ? false : { opacity: 0, y: 14 }}
      animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
    >
      {/* ── SIDEBAR ── */}
      <motion.aside
        className="role-sidebar"
        initial={reduceMotion ? false : { opacity: 0, x: -20 }}
        animate={reduceMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      >
        <Brand />

        <div className="workspace-switcher">
          <div className="workspace-avatar">V</div>
          <div>
            <strong>Vaultline</strong>
            <span>{role}</span>
          </div>
        </div>

        <nav className="role-nav">
          <p>Workspace</p>
          {navByRole[role].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                className={`nav-item ${active === item.label ? "active" : ""} ${item.danger ? "danger" : ""}`}
                onClick={() => item.label === "Audit trail" && role === "Security Analyst" ? openAuditTrail() : setActive(item.label)}
              >
                <span className="nav-symbol"><Icon size={17} /></span>
                <span>{item.label}</span>
                {item.count && <b>{item.count}</b>}
              </button>
            );
          })}

          <p className="nav-label-gap">System</p>
          <button
            className={`nav-item ${active === "Workspace settings" ? "active" : ""}`}
            onClick={() => setActive("Workspace settings")}
          >
            <span className="nav-symbol"><Settings2 size={17} /></span>
            <span>Workspace settings</span>
          </button>
        </nav>

        <div className="security-status">
          <div className="status-icon"><ShieldCheck size={15} /></div>
          <div>
            <strong>TOTP MFA enforced</strong>
            <span>Access actions are audit-logged</span>
          </div>
          <span className="pulse" />
        </div>

        <div className="profile">
          <div className="profile-avatar">
            {identity.slice(0, 2).toUpperCase()}
          </div>
          <div>
            <strong>{identity}</strong>
            <span>{role}</span>
          </div>
        </div>

        <button
          className="logout-button"
          onClick={() => setShowLogoutModal(true)}
          title="Sign out of your workspace"
        >
          <LogOut size={16} />
          <span>Sign out</span>
        </button>
      </motion.aside>

      {/* ── CONTENT ── */}
      <section className="role-content">
        <motion.header
          className="topbar"
          initial={reduceMotion ? false : { opacity: 0, y: -10 }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], delay: 0.05 }}
        >
          <div className="breadcrumb">
            <span>Workspace</span>
            <span>/</span>
            <strong>{active}</strong>
          </div>
          <div className="top-actions">
            <button className="icon-button" aria-label="Search secrets" title="Search secrets" onClick={() => setActive("Secrets Directory")}><Search size={17} /></button>
            <button className="icon-button" aria-label="Open access notifications" title="Open access notifications" onClick={() => role === "Team Lead" ? setActive("Approval queue") : role === "Developer" ? setActive("My active leases") : openAuditTrail()}><Bell size={17} /></button>
          </div>
        </motion.header>

        <motion.div
          className="role-page"
          key={active}
          initial={reduceMotion ? false : { opacity: 0, y: 16 }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        >
          {renderPage()}
        </motion.div>
      </section>

      {/* ── LOGOUT MODAL ── */}
      {showLogoutModal && (
        <div className="modal-backdrop" onClick={() => setShowLogoutModal(false)}>
          <div className="request-modal logout-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <span className="eyebrow"><span className="eyebrow-line" />Session management</span>
                <h2>Sign out of vaultline.</h2>
                <p>This browser session will be signed out locally. Vault leases, audit records, and sessions on other devices are not revoked.</p>
              </div>
              <button className="close-button" onClick={() => setShowLogoutModal(false)}><X size={18} /></button>
            </div>
            <div className="modal-note logout-note">
              <LogOut size={16} />
              <span>Signed in as <strong>{identity}</strong> · {role}</span>
            </div>
            <div className="logout-actions">
              <button className="secondary-button" onClick={() => setShowLogoutModal(false)}>
                Cancel
              </button>
              <button className="danger-button" onClick={handleLogout}>
                <LogOut size={15} /> Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── TOAST ── */}
      {showToast && (
        <div className="toast">
          <div className="toast-check"><Check size={14} /></div>
          <div>
            <strong>Workspace update</strong>
            <span>{toastMessage}</span>
          </div>
          <button onClick={() => setShowToast(false)}><X size={14} /></button>
        </div>
      )}
    </motion.main>
  );
}
