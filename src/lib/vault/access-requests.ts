import 'server-only';
import { vaultAccess } from './access';
import { allowAttempt } from '@/lib/security/rate-limit';

export type AccessRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type AccessEnvironment = 'PROD' | 'STAGING' | 'DEV';

export type RequestableSecret = {
  id: string;
  name: string;
  environment: AccessEnvironment;
  service: string;
  hasActiveGrant: boolean;
};

export type AccessRequest = {
  id: string;
  secretId: string;
  secretName: string;
  environment: AccessEnvironment;
  requesterId: string;
  purpose: string;
  requestedTtlMinutes: number;
  status: AccessRequestStatus;
  requestedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  decidedAt: string | null;
  decisionNote: string;
  grantExpiresAt: string | null;
};

export type ActiveGrant = {
  secretId: string;
  secretName: string;
  environment: AccessEnvironment;
  service: string;
  expiresAt: string;
};

export type AccessResult<T = undefined> = {
  error: string;
  message?: string;
  data?: T;
};

const denied = { error: 'Unable to complete this operation. Check your access or contact the administrator.' };
const ttlValues = new Set([30, 60, 240, 480]);
const environments = new Set<AccessEnvironment>(['PROD', 'STAGING', 'DEV']);
const statuses = new Set<AccessRequestStatus>(['pending', 'approved', 'rejected', 'cancelled']);
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => typeof value === 'string' ? value : '';
const nullableText = (value: unknown): string | null => typeof value === 'string' ? value : null;

function requestable(row: Record<string, unknown>): RequestableSecret | null {
  const environment = text(row.environment);
  if (!uuid(row.id) || !environments.has(environment as AccessEnvironment) || typeof row.has_active_grant !== 'boolean') return null;
  return {
    id: row.id,
    name: text(row.name),
    environment: environment as AccessEnvironment,
    service: text(row.service),
    hasActiveGrant: row.has_active_grant,
  };
}

function accessRequest(row: Record<string, unknown>): AccessRequest | null {
  const environment = text(row.environment);
  const status = text(row.status);
  const ttl = row.requested_ttl_minutes;
  if (!uuid(row.id) || !uuid(row.secret_id) || !uuid(row.requester_id)
    || !environments.has(environment as AccessEnvironment) || !statuses.has(status as AccessRequestStatus)
    || !Number.isSafeInteger(ttl) || !ttlValues.has(ttl as number)
    || !text(row.requested_at) || typeof row.decision_note !== 'string') return null;
  if (row.reviewed_at !== null && !uuid(row.reviewed_by)) return null;
  if (row.decided_at !== null && !text(row.decided_at)) return null;
  if (row.grant_expires_at !== null && !text(row.grant_expires_at)) return null;
  return {
    id: row.id,
    secretId: row.secret_id,
    secretName: text(row.secret_name),
    environment: environment as AccessEnvironment,
    requesterId: row.requester_id,
    purpose: text(row.purpose),
    requestedTtlMinutes: ttl as number,
    status: status as AccessRequestStatus,
    requestedAt: text(row.requested_at),
    reviewedAt: nullableText(row.reviewed_at),
    reviewedBy: nullableText(row.reviewed_by),
    decidedAt: nullableText(row.decided_at),
    decisionNote: text(row.decision_note),
    grantExpiresAt: nullableText(row.grant_expires_at),
  };
}

function activeGrant(row: Record<string, unknown>): ActiveGrant | null {
  const environment = text(row.environment);
  if (!uuid(row.secret_id) || !environments.has(environment as AccessEnvironment) || !text(row.expires_at)) return null;
  return {
    secretId: row.secret_id,
    secretName: text(row.secret_name),
    environment: environment as AccessEnvironment,
    service: text(row.service),
    expiresAt: text(row.expires_at),
  };
}

export async function listRequestableSecrets(): Promise<AccessResult<RequestableSecret[]>> {
  try {
    const { client, access } = await vaultAccess();
    if (access.role !== 'developer') return denied;
    if (!await allowAttempt('access-list', access.userId, 120, 60_000)) return denied;
    const { data, error } = await client.rpc('vault_list_requestable');
    if (error || !Array.isArray(data)) return denied;
    return { error: '', data: data.filter(record).map(requestable).filter((row): row is RequestableSecret => row !== null) };
  } catch { return denied; }
}

export async function listAccessRequests(): Promise<AccessResult<AccessRequest[]>> {
  try {
    const { client, access } = await vaultAccess();
    if (access.role !== 'team_lead' && access.role !== 'developer') return denied;
    if (!await allowAttempt('access-list', access.userId, 120, 60_000)) return denied;
    const { data, error } = await client.rpc('vault_list_access_requests');
    if (error || !Array.isArray(data)) return denied;
    return { error: '', data: data.filter(record).map(accessRequest).filter((row): row is AccessRequest => row !== null) };
  } catch { return denied; }
}

export async function listActiveGrants(): Promise<AccessResult<ActiveGrant[]>> {
  try {
    const { client, access } = await vaultAccess();
    if (!await allowAttempt('access-list', access.userId, 120, 60_000)) return denied;
    const { data, error } = await client.rpc('vault_list_my_grants');
    if (error || !Array.isArray(data)) return denied;
    return { error: '', data: data.filter(record).map(activeGrant).filter((row): row is ActiveGrant => row !== null) };
  } catch { return denied; }
}

export async function createAccessRequest(input: unknown): Promise<AccessResult<{ id: string }>> {
  try {
    if (!record(input)) return denied;
    const secretId = input.secretId;
    const purpose = typeof input.purpose === 'string' ? input.purpose.trim() : '';
    const ttl = input.ttlMinutes;
    if (!uuid(secretId) || purpose.length < 5 || purpose.length > 120 || /[\u0000-\u001f\u007f]/.test(purpose)
      || !Number.isSafeInteger(ttl) || !ttlValues.has(ttl as number)) return denied;
    const { client, access } = await vaultAccess();
    if (access.role !== 'developer') return denied;
    if (!await allowAttempt('access-create', access.userId, 10, 15 * 60_000)) return denied;
    const { data, error } = await client.rpc('vault_create_access_request', {
      secret_id: secretId,
      purpose,
      ttl_minutes: ttl,
    });
    if (error || !uuid(data)) return denied;
    return { error: '', message: 'Access request recorded and sent to the secret owner.', data: { id: data } };
  } catch { return denied; }
}

export async function reviewAccessRequest(requestId: unknown): Promise<AccessResult> {
  try {
    if (!uuid(requestId)) return denied;
    const { client, access } = await vaultAccess();
    if (access.role !== 'team_lead') return denied;
    if (!await allowAttempt('access-review', access.userId, 30, 60_000)) return denied;
    const { error } = await client.rpc('vault_review_access_request', { request_id: requestId });
    if (error) return denied;
    return { error: '', message: 'Review recorded. The request is ready for an owner decision.' };
  } catch { return denied; }
}

export async function decideAccessRequest(input: unknown): Promise<AccessResult> {
  try {
    if (!record(input)) return denied;
    const requestId = input.requestId;
    const approved = input.approved;
    const ttl = input.ttlMinutes;
    const note = typeof input.note === 'string' ? input.note.trim() : '';
    if (!uuid(requestId) || typeof approved !== 'boolean' || note.length > 240 || /[\u0000-\u001f\u007f]/.test(note)) return denied;
    if (approved && (!Number.isSafeInteger(ttl) || !ttlValues.has(ttl as number))) return denied;
    if (!approved && ttl !== null && ttl !== undefined) return denied;
    const { client, access } = await vaultAccess();
    if (access.role !== 'team_lead') return denied;
    if (!await allowAttempt('access-decide', access.userId, 30, 60_000)) return denied;
    const { error } = await client.rpc('vault_decide_access_request', {
      request_id: requestId,
      approved,
      approved_ttl_minutes: approved ? ttl : null,
      decision_note: note,
    });
    if (error) return denied;
    return {
      error: '',
      message: approved ? 'Request approved and a time-limited grant was issued.' : 'Request rejected and the decision was recorded.',
    };
  } catch { return denied; }
}

export async function cancelAccessRequest(requestId: unknown): Promise<AccessResult> {
  try {
    if (!uuid(requestId)) return denied;
    const { client, access } = await vaultAccess();
    if (access.role !== 'developer') return denied;
    if (!await allowAttempt('access-cancel', access.userId, 20, 60_000)) return denied;
    const { error } = await client.rpc('vault_cancel_access_request', { request_id: requestId });
    if (error) return denied;
    return { error: '', message: 'Pending access request cancelled.' };
  } catch { return denied; }
}
