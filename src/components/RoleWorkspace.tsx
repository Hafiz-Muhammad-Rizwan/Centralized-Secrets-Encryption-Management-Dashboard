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
  Globe,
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
import { listSecrets } from "@/app/secrets-directory/actions";
import {
  ApprovalQueuePage,
  MyActiveLeasesPage,
  RequestAccessPage,
  RequestHistoryPage,
} from "./AccessWorkflowPages";
import { auditAndCleanBrowserStorage } from "@/lib/security/secure-coding";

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
    metrics: [
      ["Pending approvals", "07", "3 production requests"],
      ["Active leases", "24", "Across 12 engineers"],
      ["Rotation health", "96%", "2 schedules due soon"],
      ["Team access score", "94", "Excellent posture"],
    ],
    rows: [
      ["payments-prod", "Maya Chen", "PROD", "4 hours", "Jira PLAT-1842", "pending"],
      ["github-app-private-key", "Noah Williams", "DEV", "1 hour", "Task DEV-720", "pending"],
      ["orders-db-readonly", "Priya Shah", "STAGING", "8 hours", "Jira DATA-91", "approved"],
    ],
  },
  Developer: {
    eyebrow: "Developer workspace",
    title: "Access, with intent.",
    description: "Only the short-lived credentials you need, scoped to the work in front of you.",
    primary: "Request secret access",
    metrics: [
      ["Active leases", "03", "1 expires in 47m"],
      ["Time remaining", "11h", "Next in 47 minutes"],
      ["Security score", "98", "Excellent posture"],
      ["Requests this month", "12", "8 approved"],
    ],
    rows: [
      ["payments-prod", "Checkout API", "PROD", "47 minutes", "Approved lease", "active"],
      ["stripe-webhook", "Billing service", "STAGING", "3h 12m", "Approved lease", "active"],
      ["orders-db-readonly", "Orders platform", "DEV", "7h 05m", "Approved lease", "active"],
    ],
  },
  "Security Analyst": {
    eyebrow: "Security analyst workspace",
    title: "See every access signal.",
    description: "Investigate anomalies, audit the trail, and revoke risk before it becomes an incident.",
    primary: "Open audit trail",
    metrics: [
      ["Events today", "1,284", "+12% vs yesterday"],
      ["Anomalies", "02", "1 needs review"],
      ["Open incidents", "01", "Simulated response only"],
      ["Audit coverage", "100%", "Sample workspaces"],
    ],
    rows: [
      ["Production request without ticket", "Hafiz Khan", "HIGH", "8 minutes ago", "10.24.8.12", "alert"],
      ["Repeated failed reveal attempts", "svc-ci-runner", "MEDIUM", "27 minutes ago", "10.24.4.9", "alert"],
      ["Lease revoked early", "Jordan Davis", "LOW", "1 hour ago", "10.24.7.31", "resolved"],
    ],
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

function RotationSchedulesPage() {
  const schedules = [
    { name: "payments-prod", interval: "Every 7 days", lastRotated: "3 days ago", nextRotation: "In 4 days", status: "ok" },
    { name: "stripe-webhook", interval: "Every 14 days", lastRotated: "12 days ago", nextRotation: "In 2 days", status: "due" },
    { name: "github-app-private-key", interval: "Every 30 days", lastRotated: "1 day ago", nextRotation: "In 29 days", status: "ok" },
    { name: "redis-cache-prod", interval: "Every 7 days", lastRotated: "8 days ago", nextRotation: "Overdue", status: "overdue" },
    { name: "orders-db-readonly", interval: "Every 14 days", lastRotated: "5 days ago", nextRotation: "In 9 days", status: "ok" },
    { name: "aws-deploy-key", interval: "Every 30 days", lastRotated: "5 days ago", nextRotation: "In 25 days", status: "ok" },
  ];

  return (
    <div className="sub-page"><span className="simulation-badge">SIMULATED / DEMO ONLY</span>
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Rotation schedules</div>
        <h2>Secret rotation management</h2>
        <p>Monitor rotation compliance and trigger manual rotations when needed.</p>
      </div>

      <div className="stats-row">
        <div className="stat-card accent">
          <div className="stat-label">Rotation health</div>
          <div className="stat-value" style={{ color: "var(--emerald)" }}>96%</div>
          <div className="stat-sub">5 of 6 on schedule</div>
          <div className="progress-bar"><div className="progress-fill emerald" style={{ width: "96%" }} /></div>
        </div>
        <div className="stat-card amber-accent">
          <div className="stat-label">Due soon</div>
          <div className="stat-value" style={{ color: "var(--amber)" }}>1</div>
          <div className="stat-sub">stripe-webhook in 2 days</div>
        </div>
        <div className="stat-card crimson-accent">
          <div className="stat-label">Overdue</div>
          <div className="stat-value" style={{ color: "var(--crimson)" }}>1</div>
          <div className="stat-sub">redis-cache-prod</div>
        </div>
      </div>

      <div className="data-table">
        {schedules.map((s) => (
          <div className="rotation-item" key={s.name}>
            <div className={`rotation-icon ${s.status}`}>
              <RefreshCw size={16} />
            </div>
            <div className="rotation-body">
              <strong>{s.name}</strong>
              <span>{s.interval} · Last rotated {s.lastRotated}</span>
            </div>
            <span style={{ color: "var(--muted)", fontSize: "11px", minWidth: "100px", textAlign: "right" }}>{s.nextRotation}</span>
            <span className={`rotation-status ${s.status}`}>
              {s.status === "ok" ? "On schedule" : s.status === "due" ? "Due soon" : "Overdue"}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: TEAM LEAD — TEAM DIRECTORY
   ═══════════════════════════════════════════════════════════════ */

function TeamDirectoryPage() {
  const members = [
    { name: "Hafiz Khan", initials: "HK", role: "Team Lead", type: "lead", activeLeases: 2, score: 94, lastActive: "Now" },
    { name: "Maya Chen", initials: "MC", role: "Developer", type: "dev", activeLeases: 4, score: 97, lastActive: "5m ago" },
    { name: "Noah Williams", initials: "NW", role: "Developer", type: "dev", activeLeases: 1, score: 99, lastActive: "12m ago" },
    { name: "Priya Shah", initials: "PS", role: "Developer", type: "dev", activeLeases: 3, score: 95, lastActive: "1h ago" },
    { name: "Jordan Davis", initials: "JD", role: "Developer", type: "dev", activeLeases: 2, score: 98, lastActive: "32m ago" },
    { name: "Zaid Ahmed", initials: "ZA", role: "Security Analyst", type: "security", activeLeases: 0, score: 100, lastActive: "3m ago" },
    { name: "Liam Anderson", initials: "LA", role: "Developer", type: "dev", activeLeases: 1, score: 96, lastActive: "2h ago" },
    { name: "Sophia Martinez", initials: "SM", role: "Developer", type: "dev", activeLeases: 2, score: 93, lastActive: "45m ago" },
  ];

  return (
    <div className="sub-page"><span className="simulation-badge">SIMULATED / DEMO ONLY</span>
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Team directory</div>
        <h2>Your team members</h2>
        <p>Manage team access and view individual security posture scores.</p>
      </div>

      <div className="stats-row">
        <div className="stat-card accent">
          <div className="stat-label">Team members</div>
          <div className="stat-value">8</div>
          <div className="stat-sub">6 developers, 1 lead, 1 analyst</div>
        </div>
        <div className="stat-card blue-accent">
          <div className="stat-label">Avg. security score</div>
          <div className="stat-value" style={{ color: "var(--blue)" }}>96.5</div>
          <div className="stat-sub">Excellent team posture</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Active leases</div>
          <div className="stat-value">15</div>
          <div className="stat-sub">Across all members</div>
        </div>
      </div>

      <div className="team-grid">
        {members.map((m) => (
          <div className="team-card" key={m.name}>
            <div className={`team-avatar ${m.type}`}>{m.initials}</div>
            <div className="team-info">
              <strong>{m.name}</strong>
              <span>{m.activeLeases} active leases · Score: {m.score} · {m.lastActive}</span>
              <span className={`team-role ${m.type}`}>{m.role}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: DEVELOPER — SECURITY POSTURE
   ═══════════════════════════════════════════════════════════════ */

function SecurityPosturePage({ onNavigate }: { onNavigate: (page: string) => void }) {
  return (
    <div className="sub-page"><span className="simulation-badge">SIMULATED / DEMO ONLY</span>
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Security posture</div>
        <h2>Your security health</h2>
        <p>Monitor your access patterns and compliance status.</p>
      </div>

      <div className="stats-row">
        <div className="stat-card accent">
          <div className="stat-label">Security score</div>
          <div className="stat-value" style={{ color: "var(--emerald)" }}>98</div>
          <div className="stat-sub">Excellent posture</div>
          <div className="progress-bar"><div className="progress-fill emerald" style={{ width: "98%" }} /></div>
        </div>
        <div className="stat-card blue-accent">
          <div className="stat-label">MFA status</div>
          <div className="stat-value" style={{ color: "var(--blue)" }}>Active</div>
          <div className="stat-sub">TOTP sign-in; hardware keys not implemented</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Last audit</div>
          <div className="stat-value">Today</div>
          <div className="stat-sub">Continuous monitoring</div>
        </div>
      </div>

      <div className="settings-grid">
        <div className="setting-card">
          <div className="setting-icon emerald"><ShieldCheck size={20} /></div>
          <div className="setting-body">
            <strong>Multi-factor authentication</strong>
            <span>FIDO2 hardware keys are not implemented; real sign-in uses TOTP</span>
          </div>
          <div className="setting-action"><span className="simulation-badge">Not implemented</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon emerald"><Lock size={20} /></div>
          <div className="setting-body">
            <strong>Plaintext handling</strong>
            <span>Authorized reveals deliver plaintext to the browser; zero exposure is not claimed</span>
          </div>
          <div className="setting-action"><span className="simulation-badge">Not implemented</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon emerald"><Activity size={20} /></div>
          <div className="setting-body">
            <strong>Audit logging</strong>
            <span>This demo panel does not collect events; use Recorded audit events</span>
          </div>
          <div className="setting-action"><span className="simulation-badge">Not implemented</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon emerald"><RefreshCw size={20} /></div>
          <div className="setting-body">
            <strong>Auto-revocation</strong>
            <span>Server vault grants enforce expiry; this panel does not configure a scheduler</span>
          </div>
          <div className="setting-action"><span className="simulation-badge">Not implemented</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon amber"><AlertTriangle size={20} /></div>
          <div className="setting-body">
            <strong>Lease expiry warning</strong>
            <span>1 lease (payments-prod) expires in 47 minutes</span>
          </div>
          <div className="setting-action">
            <button className="outline-button" onClick={() => onNavigate("My active leases")}>Review active grants</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: SECURITY ANALYST — AUDIT TRAIL
   ═══════════════════════════════════════════════════════════════ */

function AnomalyCenterPage({ onNavigate }: { onNavigate: () => void }) {
  const anomalies = [
    {
      title: "Production request without ticket",
      description: "Hafiz Khan requested access to payments-prod without a linked ticket or justification. This is unusual for production requests.",
      severity: "high" as const,
      user: "Hafiz Khan",
      ip: "10.24.8.12",
      time: "8 minutes ago",
      icon: AlertOctagon,
    },
    {
      title: "Repeated failed reveal attempts",
      description: "The service account svc-ci-runner attempted to reveal payments-prod 5 times within 2 minutes. All attempts were denied.",
      severity: "medium" as const,
      user: "svc-ci-runner",
      ip: "10.24.4.9",
      time: "27 minutes ago",
      icon: AlertTriangle,
    },
    {
      title: "Unusual access pattern detected",
      description: "Jordan Davis accessed 4 different secrets in rapid succession from an IP not previously associated with their account.",
      severity: "medium" as const,
      user: "Jordan Davis",
      ip: "192.168.1.100",
      time: "1 hour ago",
      icon: Activity,
    },
    {
      title: "Off-hours access attempt",
      description: "Login attempt detected outside of regular working hours (3:42 AM local time). Access was granted but flagged for review.",
      severity: "low" as const,
      user: "Noah Williams",
      ip: "10.24.5.14",
      time: "6 hours ago",
      icon: Clock,
    },
  ];

  return (
    <div className="sub-page"><span className="simulation-badge">SIMULATED / DEMO ONLY</span>
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Anomaly center</div>
        <h2>Detected anomalies</h2>
        <p>Events that deviate from normal patterns and need investigation.</p>
      </div>

      <div className="stats-row">
        <div className="stat-card crimson-accent">
          <div className="stat-label">High severity</div>
          <div className="stat-value" style={{ color: "var(--crimson)" }}>1</div>
          <div className="stat-sub">Needs immediate review</div>
        </div>
        <div className="stat-card amber-accent">
          <div className="stat-label">Medium severity</div>
          <div className="stat-value" style={{ color: "var(--amber)" }}>2</div>
          <div className="stat-sub">Investigation recommended</div>
        </div>
        <div className="stat-card blue-accent">
          <div className="stat-label">Low severity</div>
          <div className="stat-value" style={{ color: "var(--blue)" }}>1</div>
          <div className="stat-sub">Informational</div>
        </div>
      </div>

      <div className="anomaly-cards">
        {anomalies.map((a) => {
          const Icon = a.icon;
          return (
            <div className={`anomaly-card ${a.severity}`} key={a.title}>
              <div className={`anomaly-card-icon`} style={{
                color: a.severity === "high" ? "var(--crimson)" : a.severity === "medium" ? "var(--amber)" : "var(--blue)",
                background: a.severity === "high" ? "rgba(248,113,113,.08)" : a.severity === "medium" ? "rgba(251,191,36,.08)" : "rgba(96,165,250,.08)",
              }}>
                <Icon size={17} />
              </div>
              <div className="anomaly-card-body">
                <strong>{a.title}</strong>
                <p>{a.description}</p>
                <div className="anomaly-meta">
                  <span className={`severity-badge ${a.severity}`}>{a.severity.toUpperCase()}</span>
                  <span>{a.user}</span>
                  <span><Globe size={11} /> {a.ip}</span>
                  <span><Clock size={11} /> {a.time}</span>
                </div>
              </div>
              <button className="outline-button" onClick={onNavigate} style={{ alignSelf: "flex-start", marginTop: "4px" }}>
                Open audit trail
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: SECURITY ANALYST — KILL SWITCH
   ═══════════════════════════════════════════════════════════════ */

function KillSwitchPage() {
  return (
    <div className="sub-page"><span className="simulation-badge">SIMULATED / DEMO ONLY</span>
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Emergency response</div>
        <h2>Kill switch</h2>
        <p>Workspace-wide lockdown is not implemented. No button on this page changes grants, sessions, or memberships.</p>
      </div>

      <div className="panel" style={{ overflow: "visible" }}>
        <div className="kill-switch-container">
          <div className="kill-switch-btn" aria-disabled="true">
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
              <Zap size={36} />
              <span style={{ fontSize: "11px", letterSpacing: "2px" }}>NOT IMPLEMENTED</span>
            </div>
          </div>
          <h3 style={{ fontSize: "18px", fontWeight: 600, letterSpacing: "-.5px", marginBottom: "8px" }}>Emergency Kill Switch</h3>
          <p className="kill-switch-status">Simulated system status: <span style={{ color: "var(--emerald)" }}>Not connected to live monitoring</span></p>
          <div className="kill-switch-note">
            <AlertTriangle size={15} />
            <span>A real workspace kill switch requires persistent lock state, enforced authorization checks, and a tested recovery procedure.</span>
          </div>
        </div>
      </div>

      <div className="settings-grid" style={{ marginTop: "20px" }}>
        <div className="setting-card">
          <div className="setting-icon emerald"><Shield size={20} /></div>
          <div className="setting-body">
            <strong>Active leases to revoke</strong>
            <span>24 leases across 12 engineers will be terminated</span>
          </div>
          <span style={{ color: "var(--amber)", fontSize: "14px", fontWeight: 600 }}>24</span>
        </div>
        <div className="setting-card">
          <div className="setting-icon blue"><Users size={20} /></div>
          <div className="setting-body">
            <strong>Affected team members</strong>
            <span>All 8 team members will lose active access</span>
          </div>
          <span style={{ color: "var(--blue)", fontSize: "14px", fontWeight: 600 }}>8</span>
        </div>
        <div className="setting-card">
          <div className="setting-icon amber"><Clock size={20} /></div>
          <div className="setting-body">
            <strong>Recovery time estimate</strong>
            <span>Re-approval and lease re-issuance required for each member</span>
          </div>
          <span style={{ color: "var(--muted)", fontSize: "12px" }}>~15 min</span>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: SECURITY ANALYST — INCIDENT HISTORY
   ═══════════════════════════════════════════════════════════════ */

function IncidentHistoryPage() {
  const incidents = [
    { title: "Unauthorized access attempt blocked", severity: "high" as const, time: "2 days ago", status: "Resolved", resolution: "IP blocked, credentials rotated" },
    { title: "Unusual bulk secret access", severity: "medium" as const, time: "1 week ago", status: "Resolved", resolution: "Confirmed as deployment script" },
    { title: "Kill switch activated (drill)", severity: "low" as const, time: "2 weeks ago", status: "Resolved", resolution: "Quarterly security drill" },
    { title: "Failed MFA bypass attempt", severity: "high" as const, time: "3 weeks ago", status: "Resolved", resolution: "Account locked, user re-verified" },
    { title: "Stale credentials detected", severity: "medium" as const, time: "1 month ago", status: "Resolved", resolution: "Credentials rotated automatically" },
  ];

  return (
    <div className="sub-page"><span className="simulation-badge">SIMULATED / DEMO ONLY</span>
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Incident history</div>
        <h2>Past security incidents</h2>
        <p>Complete history of security incidents and their resolutions.</p>
      </div>

      <div className="stats-row">
        <div className="stat-card accent">
          <div className="stat-label">Total incidents</div>
          <div className="stat-value">5</div>
          <div className="stat-sub">Last 30 days</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Resolution rate</div>
          <div className="stat-value" style={{ color: "var(--emerald)" }}>100%</div>
          <div className="stat-sub">All incidents resolved</div>
          <div className="progress-bar"><div className="progress-fill emerald" style={{ width: "100%" }} /></div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Avg. resolution time</div>
          <div className="stat-value">23m</div>
          <div className="stat-sub">Under 30m SLA target</div>
        </div>
      </div>

      <div className="anomaly-cards">
        {incidents.map((inc) => (
          <div className={`anomaly-card ${inc.severity}`} key={inc.title}>
            <div className={`anomaly-card-icon`} style={{
              color: inc.severity === "high" ? "var(--crimson)" : inc.severity === "medium" ? "var(--amber)" : "var(--blue)",
              background: inc.severity === "high" ? "rgba(248,113,113,.08)" : inc.severity === "medium" ? "rgba(251,191,36,.08)" : "rgba(96,165,250,.08)",
            }}>
              <Shield size={17} />
            </div>
            <div className="anomaly-card-body">
              <strong>{inc.title}</strong>
              <p>{inc.resolution}</p>
              <div className="anomaly-meta">
                <span className={`severity-badge ${inc.severity}`}>{inc.severity.toUpperCase()}</span>
                <span className={`env emerald`}>{inc.status.toUpperCase()}</span>
                <span><Clock size={11} /> {inc.time}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SUB-PAGE: WORKSPACE SETTINGS (SHARED)
   ═══════════════════════════════════════════════════════════════ */

function WorkspaceSettingsPage() {
  return (
    <div className="sub-page"><span className="simulation-badge">SIMULATED / DEMO ONLY</span>
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Settings</div>
        <h2>Workspace settings</h2>
        <p>These example controls do not change server security policies.</p>
      </div>

      <div className="settings-grid">
        <div className="setting-card">
          <div className="setting-icon emerald"><Shield size={20} /></div>
          <div className="setting-body">
            <strong>MFA configuration example</strong>
            <span>Real MFA is enforced on the server and cannot be disabled here</span>
          </div>
          <div className="setting-action"><span className="simulation-badge">Not implemented</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon blue"><Clock size={20} /></div>
          <div className="setting-body">
            <strong>Maximum lease TTL</strong>
            <span>Set the maximum time-to-live for any secret lease</span>
          </div>
          <div className="setting-action"><span className="env slate">8 hours · example only</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon amber"><RefreshCw size={20} /></div>
          <div className="setting-body">
            <strong>Auto-rotation policy</strong>
            <span>Automatically rotate secrets on a defined schedule</span>
          </div>
          <div className="setting-action"><span className="simulation-badge">Not implemented</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon purple"><Activity size={20} /></div>
          <div className="setting-body">
            <strong>Continuous audit logging</strong>
            <span>This demo control has no effect; database vault events are recorded separately</span>
          </div>
          <div className="setting-action"><span className="simulation-badge">Not implemented</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon emerald"><Bell size={20} /></div>
          <div className="setting-body">
            <strong>Anomaly notifications</strong>
            <span>Send alerts when unusual access patterns are detected</span>
          </div>
          <div className="setting-action"><span className="simulation-badge">Not implemented</span></div>
        </div>
        <div className="setting-card">
          <div className="setting-icon crimson"><Zap size={20} /></div>
          <div className="setting-body">
            <strong>Kill switch authorization</strong>
            <span>Two-person authorization is not implemented</span>
          </div>
          <div className="setting-action"><span className="simulation-badge">Not implemented</span></div>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   OVERVIEW PAGE CONTENT (PER ROLE)
   ═══════════════════════════════════════════════════════════════ */

function OverviewContent({ role, content, onAction, onNavigate, liveVaultCount }: {
  role: WorkspaceRole;
  content: typeof roleContent[WorkspaceRole];
  onAction: () => void;
  onNavigate: (page: string) => void;
  liveVaultCount?: number | null;
}) {
  return (
    <>
      <span className="simulation-badge">SAMPLE METRICS · LIVE VAULT COUNT WHEN AVAILABLE</span>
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

      <div className="metric-grid">
        {content.metrics.map(([label, value, foot], index) => (
          <div className={`metric-card ${index === 0 ? "primary-metric" : ""}`} key={label}>
            <div className="metric-top">
              <span>{label}</span>
              <div className={`metric-icon ${index === 0 ? "emerald" : index === 1 ? "amber" : index === 2 ? "blue" : "purple"}`}>
                {role === "Security Analyst" && index === 2 ? <AlertOctagon size={16} /> :
                  role === "Team Lead" && index === 0 ? <UsersRound size={16} /> :
                    <KeyRound size={16} />}
              </div>
            </div>
            <strong>{value}</strong>
            <div className="metric-foot">
              <span className={index === 1 ? "amber-text" : "up"}>{foot}</span>
              <span>sample</span>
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
            <button className="text-button" onClick={() => onNavigate(role === "Team Lead" ? "Approval queue" : role === "Security Analyst" ? "Audit trail" : "My active leases")}>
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
            {content.rows.map((row) => (
              <div className="role-table-row" key={row[0]}>
                <div>
                  <strong>{row[0]}</strong>
                  <span>{row[4]}</span>
                </div>
                <span>{row[1]}</span>
                <span className={`env ${row[2] === "PROD" || row[2] === "HIGH" ? "amber" : "emerald"}`}>{row[2]}</span>
                <span>{row[3]}</span>
                {row[5] === "pending" || row[5] === "alert" || row[5] === "active" ? (
                  <button
                    className={`status-pill ${row[5]}`}
                    onClick={() => onNavigate(row[5] === "pending" ? "Approval queue" : row[5] === "alert" ? "Audit trail" : "Secrets Directory")}
                  >
                    {row[5] === "pending" ? "Review" : row[5] === "alert" ? "Investigate" : "Open directory"}
                  </button>
                ) : <span className={`status-pill ${row[5]}`}>{row[5]}</span>}
              </div>
            ))}
          </div>
        </div>

        <div className="panel role-side-panel">
          <div className="panel-header">
            <div>
              <h2>{role === "Security Analyst" ? "Response readiness" : role === "Team Lead" ? "Team posture" : "Access posture"}</h2>
              <p>Static sample metrics · not live monitoring.</p>
            </div>
          </div>
          <div className="score-ring">
            <div className="ring-inner">
              <strong>{role === "Security Analyst" ? "100" : role === "Team Lead" ? "94" : "98"}</strong>
              <span>Excellent</span>
            </div>
          </div>
          <div className="posture-items">
            <div>
              <span className="check-circle"><Check size={12} /></span>
              <span>MFA enforcement</span>
              <b>Secure</b>
            </div>
            <div>
              <span className="check-circle"><Check size={12} /></span>
              <span>Audit logging</span>
              <b>Sample</b>
            </div>
            <div>
              <span className="warning-circle"><AlertTriangle size={12} /></span>
              <span>{role === "Security Analyst" ? "1 signal needs review" : "1 lease expires soon"}</span>
              <b className="warning-text">Review</b>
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
          <span><span className="live-dot" /> Not connected to live monitoring</span>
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

  const handlePrimaryAction = () => {
    if (role === "Developer") {
      setActive("Request access");
    } else if (role === "Team Lead") {
      setActive("Approval queue");
    } else {
      setActive("Audit trail");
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
    if (active === "Audit trail") return <div className="sub-page"><span className="simulation-badge">SIMULATED / DEMO ONLY</span><h2>Recorded audit events</h2><a href="/audit/">Open database audit events</a></div>;

    /* Settings (shared) */
    if (active === "Workspace settings") return <WorkspaceSettingsPage />;

    /* Team Lead pages */
    if (role === "Team Lead") {
      switch (active) {
        case "Approval queue": return <ApprovalQueuePage onToast={triggerToast} onChanged={() => setDirectoryRefreshKey((value) => value + 1)} />;
        case "Rotation schedules": return <RotationSchedulesPage />;
        case "Team directory": return <TeamDirectoryPage />;
      }
    }

    /* Developer pages */
    if (role === "Developer") {
      switch (active) {
        case "My active leases": return <MyActiveLeasesPage onOpenDirectory={() => setActive("Secrets Directory")} onRequestAccess={(secretId) => { setRequestedSecretId(secretId); setActive("Request access"); }} />;
        case "Request access": return <RequestAccessPage initialSecretId={requestedSecretId} onToast={triggerToast} onChanged={() => setDirectoryRefreshKey((value) => value + 1)} />;
        case "Request history": return <RequestHistoryPage onToast={triggerToast} onChanged={() => setDirectoryRefreshKey((value) => value + 1)} />;
        case "Security posture": return <SecurityPosturePage onNavigate={setActive} />;
      }
    }

    /* Security Analyst pages */
    if (role === "Security Analyst") {
      switch (active) {
        case "Anomaly center": return <AnomalyCenterPage onNavigate={() => setActive("Audit trail")} />;
        case "Kill switch": return <KillSwitchPage />;
        case "Incident history": return <IncidentHistoryPage />;
      }
    }

    /* Overview (default) */
    return <OverviewContent role={role} content={content} onAction={handlePrimaryAction} onNavigate={setActive} liveVaultCount={liveVaultCount} />;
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
          <div className="workspace-avatar">AC</div>
          <div>
            <strong>Acme Cloud</strong>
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
                onClick={() => setActive(item.label)}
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
            <strong>Shield is active</strong>
            <span>Not connected to live monitoring</span>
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
            <button className="icon-button" aria-label="Open access notifications" title="Open access notifications" onClick={() => setActive(role === "Team Lead" ? "Approval queue" : role === "Developer" ? "My active leases" : "Audit trail")}><Bell size={17} /></button>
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
