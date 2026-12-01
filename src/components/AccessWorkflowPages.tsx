'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ClipboardCheck,
  Clock,
  Eye,
  FileKey2,
  Hash,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  cancelPendingAccessRequest,
  loadAccessRequests,
  loadActiveGrants,
  loadRequestableSecrets,
  recordAccessDecision,
  recordAccessReview,
  submitAccessRequest,
} from '@/app/access-requests/actions';
import type {
  AccessRequest,
  AccessRequestStatus,
  ActiveGrant,
  RequestableSecret,
} from '@/app/access-requests/actions';

const ttlOptions = [30, 60, 240, 480] as const;
const ttlLabel = (minutes: number) => minutes < 60 ? `${minutes} minutes` : `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`;
const formatDate = (value: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const statusLabel = (status: AccessRequestStatus) => status.charAt(0).toUpperCase() + status.slice(1);

function WorkflowNotice({ error }: { error: string }) {
  if (!error) return null;
  return <div className="modal-note" role="alert"><X size={16} /><span>{error}</span></div>;
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="panel" style={{ padding: '28px', textAlign: 'center', color: 'var(--muted)', fontSize: '13px' }}>{children}</div>;
}

export function ApprovalQueuePage({ onToast, onChanged }: { onToast: (message: string) => void; onChanged: () => void }) {
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AccessRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState('');
  const [approvedTtl, setApprovedTtl] = useState(60);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await loadAccessRequests();
      if (result.error || !result.data) {
        setError(result.error || 'Unable to load access requests.');
        setRequests([]);
        return;
      }
      setError('');
      setRequests(result.data);
    } catch {
      setError('Unable to load access requests.');
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void loadAccessRequests().then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.error || !result.data) {
        setError(result.error || 'Unable to load access requests.');
        setRequests([]);
        return;
      }
      setError('');
      setRequests(result.data);
    }).catch(() => {
      if (!active) return;
      setLoading(false);
      setError('Unable to load access requests.');
      setRequests([]);
    });
    return () => { active = false; };
  }, []);

  const visible = useMemo(() => requests.filter((request) => {
    const matchesFilter = filter === 'all' || request.status === filter;
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || `${request.secretName} ${request.purpose} ${request.requesterId}`.toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  }), [filter, requests, search]);

  const openReview = async (request: AccessRequest) => {
    setSelected(request);
    setModalError('');
    setNote('');
    setApprovedTtl(request.requestedTtlMinutes >= 60 ? 60 : 30);
    if (request.reviewedAt) return;
    setBusy(true);
    let result;
    try {
      result = await recordAccessReview(request.id);
    } catch {
      setBusy(false);
      setModalError('Unable to record the review. Try again.');
      return;
    }
    setBusy(false);
    if (result.error) {
      setModalError(result.error);
      return;
    }
    setSelected({ ...request, reviewedAt: new Date().toISOString() });
    onToast(result.message || 'Review recorded.');
    await load();
    onChanged();
  };

  const decide = async (approved: boolean) => {
    if (!selected || !selected.reviewedAt) return;
    setBusy(true);
    setModalError('');
    let result;
    try {
      result = await recordAccessDecision({
        requestId: selected.id,
        approved,
        ttlMinutes: approved ? approvedTtl : null,
        note,
      });
    } catch {
      setBusy(false);
      setModalError('Unable to record the decision. Try again.');
      return;
    }
    setBusy(false);
    if (result.error) {
      setModalError(result.error);
      return;
    }
    setSelected(null);
    onToast(result.message || 'Decision recorded.');
    await load();
    onChanged();
  };

  const pendingCount = requests.filter((request) => request.status === 'pending').length;
  const approvedCount = requests.filter((request) => request.status === 'approved').length;
  const rejectedCount = requests.filter((request) => request.status === 'rejected').length;

  return (
    <div className="sub-page">
      <span className="env emerald">DATABASE-BACKED ACCESS REVIEW</span>
      <div className="sub-page-header">
        <div className="eyebrow"><span className="eyebrow-line" />Approval queue</div>
        <h2>Requests needing your decision</h2>
        <p>Review records a durable audit event. Approval is owner-only and issues a grant that expires automatically.</p>
      </div>

      <WorkflowNotice error={error} />
      <div className="stats-row">
        <div className="stat-card amber-accent"><div className="stat-label">Pending review</div><div className="stat-value" style={{ color: 'var(--amber)' }}>{pendingCount}</div><div className="stat-sub">Recorded requests</div></div>
        <div className="stat-card accent"><div className="stat-label">Approved</div><div className="stat-value" style={{ color: 'var(--emerald)' }}>{approvedCount}</div><div className="stat-sub">With enforced grant expiry</div></div>
        <div className="stat-card"><div className="stat-label">Rejected</div><div className="stat-value">{rejectedCount}</div><div className="stat-sub">Recorded owner decisions</div></div>
      </div>

      <div className="action-bar">
        <div className="action-bar-left">
          <div className="search-input"><Search size={15} /><input aria-label="Search access requests" placeholder="Search requests..." value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          {(['all', 'pending', 'approved', 'rejected'] as const).map((value) => (
            <button key={value} className={`filter-button ${filter === value ? 'active' : ''}`} onClick={() => setFilter(value)}>{value.charAt(0).toUpperCase() + value.slice(1)}</button>
          ))}
          <button className="filter-button" onClick={() => void load()} disabled={loading}><RefreshCw size={13} /> Refresh</button>
        </div>
      </div>

      {loading && requests.length === 0 ? <EmptyState>Loading recorded access requests…</EmptyState> : visible.length === 0 ? <EmptyState>No access requests match this view.</EmptyState> : (
        <div className="data-table">
          <div className="data-table-head cols-5"><span>Secret</span><span>Requester</span><span>Environment</span><span>TTL / Ticket</span><span>Action</span></div>
          {visible.map((request) => (
            <div className="data-table-row cols-5" key={request.id}>
              <div><strong>{request.secretName}</strong><span style={{ color: 'var(--dim)', fontSize: '10px', display: 'block' }}>{formatDate(request.requestedAt)}</span></div>
              <span title={request.requesterId}>{request.requesterId.slice(0, 8)}</span>
              <span className={`env ${request.environment === 'PROD' ? 'amber' : request.environment === 'STAGING' ? 'emerald' : 'slate'}`}>{request.environment}</span>
              <div><span style={{ color: 'var(--text)', fontSize: '11.5px' }}>{ttlLabel(request.requestedTtlMinutes)}</span><span style={{ color: 'var(--dim)', fontSize: '10px', marginTop: '2px', display: 'block' }}>{request.purpose}</span></div>
              {request.status === 'pending' ? (
                <button className={`status-pill ${request.reviewedAt ? 'approved' : 'pending'}`} onClick={() => void openReview(request)} disabled={busy}>{request.reviewedAt ? 'Decide' : 'Review'}</button>
              ) : <span className={`status-pill ${request.status}`}>{statusLabel(request.status)}</span>}
            </div>
          ))}
        </div>
      )}

      {selected && (
        <div className="modal-backdrop" onClick={() => !busy && setSelected(null)}>
          <div className="request-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div><span className="eyebrow"><span className="eyebrow-line" />Owner decision</span><h2>Review access request</h2><p>{selected.secretName} · {selected.environment} · {ttlLabel(selected.requestedTtlMinutes)}</p></div>
              <button className="close-button" aria-label="Close review" onClick={() => setSelected(null)} disabled={busy}><X size={18} /></button>
            </div>
            <div className="modal-note"><Hash size={16} /><span><strong>Purpose:</strong> {selected.purpose}</span></div>
            <WorkflowNotice error={modalError} />
            {!selected.reviewedAt ? (
              <button className="primary-button full" disabled={busy} onClick={() => void openReview(selected)}><ClipboardCheck size={15} /> {busy ? 'Recording review…' : 'Record review'}</button>
            ) : (
              <>
                <div className="modal-note"><Check size={16} /><span>Review recorded. Approval cannot exceed the requested TTL.</span></div>
                <label>Approved time-to-live
                  <select value={approvedTtl} onChange={(event) => setApprovedTtl(Number(event.target.value))} disabled={busy}>
                    {ttlOptions.filter((ttl) => ttl <= selected.requestedTtlMinutes).map((ttl) => <option key={ttl} value={ttl}>{ttlLabel(ttl)}</option>)}
                  </select>
                </label>
                <label>Decision note (optional)
                  <input value={note} maxLength={240} onChange={(event) => setNote(event.target.value)} placeholder="Record the reason for this decision" disabled={busy} />
                </label>
                <div className="logout-actions">
                  <button className="danger-button" disabled={busy} onClick={() => void decide(false)}>Reject request</button>
                  <button className="primary-button" disabled={busy} onClick={() => void decide(true)}><ShieldCheck size={15} /> {busy ? 'Saving decision…' : 'Approve & issue grant'}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function RequestAccessPage({ initialSecretId = '', onToast, onChanged }: { initialSecretId?: string; onToast: (message: string) => void; onChanged: () => void }) {
  const [secrets, setSecrets] = useState<RequestableSecret[]>([]);
  const [selectedSecret, setSelectedSecret] = useState('');
  const [purpose, setPurpose] = useState('');
  const [ttl, setTtl] = useState<number>(60);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    void loadRequestableSecrets().then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.error || !result.data) {
        setError(result.error || 'Unable to load requestable secrets.');
        setSecrets([]);
        return;
      }
      setError('');
      setSecrets(result.data);
      const requested = result.data.find((secret) => secret.id === initialSecretId)?.id || '';
      setSelectedSecret((current) => current || requested || result.data?.[0]?.id || '');
    }).catch(() => {
      if (!active) return;
      setLoading(false);
      setError('Unable to load requestable secrets.');
      setSecrets([]);
    });
    return () => { active = false; };
  }, [initialSecretId]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = purpose.trim();
    if (!selectedSecret) { setError('Select a secret to request.'); return; }
    if (trimmed.length < 5 || trimmed.length > 120 || !/^[A-Za-z0-9\s._\-#/:]{5,120}$/.test(trimmed)) {
      setError('Purpose must be 5–120 characters using letters, numbers, spaces, and . _ - # / :');
      return;
    }
    setSubmitting(true);
    setError('');
    setSuccess('');
    let result;
    try {
      result = await submitAccessRequest({ secretId: selectedSecret, purpose: trimmed, ttlMinutes: ttl });
    } catch {
      setSubmitting(false);
      setError('Unable to record the access request. Try again.');
      return;
    }
    setSubmitting(false);
    if (result.error) { setError(result.error); return; }
    setPurpose('');
    setSuccess(result.message || 'Access request recorded.');
    onToast(result.message || 'Access request recorded.');
    onChanged();
  };

  return (
    <div className="sub-page">
      <span className="env emerald">DATABASE-BACKED ACCESS REQUEST</span>
      <div className="sub-page-header"><div className="eyebrow"><span className="eyebrow-line" />Request access</div><h2>Request secret access</h2><p>Your request is stored for the secret owner. Submitting it does not grant access or reveal a value.</p></div>
      <WorkflowNotice error={error} />
      {success && <div className="modal-note" role="status"><Check size={16} /><span>{success}</span></div>}
      <div style={{ maxWidth: '560px' }}>
        <form onSubmit={submit} className="request-modal" style={{ background: 'linear-gradient(165deg, rgba(255,255,255,.96), rgba(243,247,255,.94))', border: '1px solid var(--border)', boxShadow: 'none' }}>
          <label>Secret *
            <div className="input-wrap"><FileKey2 size={16} /><select value={selectedSecret} onChange={(event) => setSelectedSecret(event.target.value)} disabled={loading || submitting} required>
              {loading && <option value="">Loading secrets…</option>}
              {!loading && secrets.length === 0 && <option value="">No requestable secrets</option>}
              {secrets.map((secret) => <option key={secret.id} value={secret.id}>{secret.name} · {secret.environment}{secret.hasActiveGrant ? ' · active grant' : ''}</option>)}
            </select></div>
          </label>
          <label>Purpose or ticket ID * (5–120 characters)
            <div className="input-wrap"><Hash size={16} /><input placeholder="e.g. PLAT-1842 · Debug webhook retries" value={purpose} maxLength={120} onChange={(event) => setPurpose(event.target.value)} disabled={submitting} required /></div>
          </label>
          <label>Requested time-to-live *
            <div className="ttl-grid">{ttlOptions.map((value) => <button key={value} type="button" className={`ttl ${ttl === value ? 'active' : ''}`} onClick={() => setTtl(value)} disabled={submitting}>{ttlLabel(value)}{value === 60 && <span>Recommended</span>}</button>)}</div>
          </label>
          <div className="modal-note"><ShieldCheck size={16} /><span>The owner can approve a shorter TTL or reject the request. Approved grants expire on the server.</span></div>
          <button type="submit" className="primary-button full" disabled={loading || submitting || secrets.length === 0}>{submitting ? 'Recording request…' : 'Submit access request'} <ArrowUpRight size={15} /></button>
        </form>
      </div>
    </div>
  );
}

export function RequestHistoryPage({ onToast, onChanged }: { onToast: (message: string) => void; onChanged: () => void }) {
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await loadAccessRequests();
      if (result.error || !result.data) { setError(result.error || 'Unable to load request history.'); setRequests([]); return; }
      setError('');
      setRequests(result.data);
    } catch {
      setError('Unable to load request history.');
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void loadAccessRequests().then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.error || !result.data) { setError(result.error || 'Unable to load request history.'); setRequests([]); return; }
      setError('');
      setRequests(result.data);
    }).catch(() => {
      if (!active) return;
      setLoading(false);
      setError('Unable to load request history.');
      setRequests([]);
    });
    return () => { active = false; };
  }, []);

  const cancel = async (request: AccessRequest) => {
    setBusyId(request.id);
    let result;
    try {
      result = await cancelPendingAccessRequest(request.id);
    } catch {
      setBusyId('');
      setError('Unable to cancel the access request. Try again.');
      return;
    }
    setBusyId('');
    if (result.error) { setError(result.error); return; }
    onToast(result.message || 'Request cancelled.');
    await load();
    onChanged();
  };

  return (
    <div className="sub-page">
      <span className="env emerald">DATABASE-BACKED REQUEST HISTORY</span>
      <div className="sub-page-header"><div className="eyebrow"><span className="eyebrow-line" />Request history</div><h2>Your access request history</h2><p>Track recorded requests, owner decisions, and granted expiry.</p></div>
      <WorkflowNotice error={error} />
      {loading && requests.length === 0 ? <EmptyState>Loading request history…</EmptyState> : requests.length === 0 ? <EmptyState>You have not submitted an access request.</EmptyState> : (
        <div className="data-table">
          <div className="data-table-head cols-5"><span>Secret</span><span>Status</span><span>Requested</span><span>TTL / Expiry</span><span>Action</span></div>
          {requests.map((request) => (
            <div className="data-table-row cols-5" key={request.id}>
              <div><strong>{request.secretName}</strong><span style={{ color: 'var(--dim)', fontSize: '10px', display: 'block' }}>{request.purpose}</span></div>
              <span className={`env ${request.status === 'approved' ? 'emerald' : request.status === 'rejected' ? 'amber' : 'slate'}`}>{request.status.toUpperCase()}</span>
              <span>{formatDate(request.requestedAt)}</span>
              <span>{ttlLabel(request.requestedTtlMinutes)}{request.grantExpiresAt ? ` · expires ${formatDate(request.grantExpiresAt)}` : ''}</span>
              {request.status === 'pending' ? <button className="outline-button" disabled={busyId === request.id} onClick={() => void cancel(request)}>Cancel</button> : <span>{request.decisionNote || '—'}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MyActiveLeasesPage({ onOpenDirectory, onRequestAccess }: { onOpenDirectory: () => void; onRequestAccess: (secretId: string) => void }) {
  const [grants, setGrants] = useState<ActiveGrant[]>([]);
  const [expiringSoon, setExpiringSoon] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void loadActiveGrants().then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.error || !result.data) { setError(result.error || 'Unable to load active grants.'); setGrants([]); return; }
      setError('');
      setGrants(result.data);
      setExpiringSoon(result.data.filter((grant) => new Date(grant.expiresAt).getTime() - Date.now() <= 60 * 60_000).length);
    }).catch(() => {
      if (!active) return;
      setLoading(false);
      setError('Unable to load active grants.');
      setGrants([]);
    });
    return () => { active = false; };
  }, []);

  return (
    <div className="sub-page">
      <span className="env emerald">DATABASE-BACKED EXPIRING GRANTS</span>
      <div className="sub-page-header"><div className="eyebrow"><span className="eyebrow-line" />Active leases</div><h2>Your active secret grants</h2><p>These grants are enforced by the database and stop authorizing reads after expiry.</p></div>
      <WorkflowNotice error={error} />
      <div className="stats-row">
        <div className="stat-card accent"><div className="stat-label">Active grants</div><div className="stat-value" style={{ color: 'var(--emerald)' }}>{grants.length}</div><div className="stat-sub">Server-enforced access</div></div>
        <div className="stat-card amber-accent"><div className="stat-label">Expiring within 1 hour</div><div className="stat-value" style={{ color: 'var(--amber)' }}>{expiringSoon}</div><div className="stat-sub">Submit a renewal request before expiry</div></div>
      </div>
      {loading && grants.length === 0 ? <EmptyState>Loading active grants…</EmptyState> : grants.length === 0 ? <EmptyState>No active grants. Request access to ask a secret owner.</EmptyState> : (
        <div className="lease-cards">
          {grants.map((grant) => (
            <div className="lease-card" key={grant.secretId}>
              <div className="lease-card-top"><div className="lease-card-icon emerald"><KeyRound size={17} /></div><div className="lease-card-info"><strong>{grant.secretName}</strong><span>{grant.service} · <span className={`env ${grant.environment === 'PROD' ? 'amber' : 'emerald'}`}>{grant.environment}</span></span></div></div>
              <div className="lease-card-meta"><span>Expires <strong>{formatDate(grant.expiresAt)}</strong></span><span><Clock size={12} /> Server enforced</span></div>
              <div className="lease-card-actions"><button className="outline-button" onClick={onOpenDirectory}><Eye size={14} /> Open in directory</button><button className="outline-button" onClick={() => onRequestAccess(grant.secretId)}><RefreshCw size={14} /> Request access renewal</button></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
