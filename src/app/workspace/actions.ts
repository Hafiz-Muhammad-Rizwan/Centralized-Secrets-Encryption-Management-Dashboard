'use server';

import { vaultAccess } from '@/lib/vault/access';
import { allowAttempt } from '@/lib/security/rate-limit';
import { audit } from '@/lib/security/audit';

export type WorkspaceMember = {
  userId: string;
  email: string;
  role: string;
  active: boolean;
  createdAt: string;
};

export type SecurityEventRow = {
  id: number;
  at: string;
  actor: string | null;
  event: string;
  objectId: string | null;
  subject: string | null;
};

export type WorkspaceResult<T = undefined> = {
  error: string;
  message?: string;
  data?: T;
};

const denied = { error: 'Unable to load workspace data. Check your access or contact the administrator.' };
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => typeof value === 'string' ? value : '';

function parseMember(row: Record<string, unknown>): WorkspaceMember | null {
  if (!uuid(row.user_id) || typeof row.active !== 'boolean') return null;
  return {
    userId: row.user_id,
    email: text(row.email),
    role: text(row.role),
    active: row.active,
    createdAt: text(row.created_at),
  };
}

function parseEvent(row: Record<string, unknown>): SecurityEventRow | null {
  if (!Number.isSafeInteger(row.id) || !text(row.at) || !text(row.event)) return null;
  return {
    id: row.id as number,
    at: text(row.at),
    actor: uuid(row.actor) ? row.actor : null,
    event: text(row.event),
    objectId: uuid(row.object_id) ? row.object_id : null,
    subject: uuid(row.subject) ? row.subject : null,
  };
}

export async function loadWorkspaceMembers(): Promise<WorkspaceResult<WorkspaceMember[]>> {
  try {
    const { client, access } = await vaultAccess();
    if (access.role !== 'team_lead' && access.role !== 'security_analyst') return denied;
    if (!await allowAttempt('workspace-members', access.userId, 60, 60_000)) return denied;
    const { data, error } = await client.rpc('list_workspace_members');
    if (error || !Array.isArray(data)) return denied;
    return { error: '', data: data.filter(record).map(parseMember).filter((m): m is WorkspaceMember => m !== null) };
  } catch {
    return denied;
  }
}

export async function loadSecurityEvents(): Promise<WorkspaceResult<SecurityEventRow[]>> {
  try {
    const { client, access } = await vaultAccess();
    if (!await allowAttempt('security-events', access.userId, 60, 60_000)) return denied;
    const { data, error } = await client.rpc('vault_events');
    if (error || !Array.isArray(data)) return denied;
    return { error: '', data: data.filter(record).map(parseEvent).filter((e): e is SecurityEventRow => e !== null) };
  } catch {
    return denied;
  }
}

export async function revokeAllWorkspaceSessions(): Promise<WorkspaceResult<{ revoked: number }>> {
  try {
    const { client, access } = await vaultAccess();
    if (access.role !== 'security_analyst') return denied;
    if (!await allowAttempt('admin-revoke-sessions', access.userId, 5, 15 * 60_000)) return denied;
    const { data, error } = await client.rpc('admin_revoke_all_sessions');
    if (error) return denied;
    await audit('sessions_revoked', access.userId);
    return {
      error: '',
      message: 'All workspace sessions were revoked. Every member must sign in again and complete MFA.',
      data: { revoked: Number.isSafeInteger(data) ? data as number : 0 },
    };
  } catch {
    return denied;
  }
}
