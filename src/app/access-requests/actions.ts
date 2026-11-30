'use server';

import {
  cancelAccessRequest,
  createAccessRequest,
  decideAccessRequest,
  listAccessRequests,
  listActiveGrants,
  listRequestableSecrets,
  reviewAccessRequest,
} from '@/lib/vault/access-requests';

export type {
  AccessEnvironment,
  AccessRequest,
  AccessRequestStatus,
  AccessResult,
  ActiveGrant,
  RequestableSecret,
} from '@/lib/vault/access-requests';

export async function loadAccessRequests() {
  return listAccessRequests();
}

export async function loadActiveGrants() {
  return listActiveGrants();
}

export async function loadRequestableSecrets() {
  return listRequestableSecrets();
}

export async function submitAccessRequest(input: unknown) {
  return createAccessRequest(input);
}

export async function recordAccessReview(requestId: unknown) {
  return reviewAccessRequest(requestId);
}

export async function recordAccessDecision(input: unknown) {
  return decideAccessRequest(input);
}

export async function cancelPendingAccessRequest(requestId: unknown) {
  return cancelAccessRequest(requestId);
}
