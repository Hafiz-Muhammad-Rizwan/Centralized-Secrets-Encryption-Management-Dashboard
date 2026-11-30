import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApprovalQueuePage,
  MyActiveLeasesPage,
  RequestAccessPage,
  RequestHistoryPage,
} from '@/components/AccessWorkflowPages';

const actions = vi.hoisted(() => ({
  loadAccessRequests: vi.fn(),
  loadActiveGrants: vi.fn(),
  loadRequestableSecrets: vi.fn(),
  submitAccessRequest: vi.fn(),
  recordAccessReview: vi.fn(),
  recordAccessDecision: vi.fn(),
  cancelPendingAccessRequest: vi.fn(),
}));

vi.mock('@/app/access-requests/actions', () => actions);

const secretId = '20000000-0000-4000-8000-000000000001';
const requestId = '30000000-0000-4000-8000-000000000001';
const requesterId = '00000000-0000-4000-8000-000000000002';
const request = {
  id: requestId,
  secretId,
  secretName: 'payments-prod',
  environment: 'PROD' as const,
  requesterId,
  purpose: 'PLAT-1842 debug checkout',
  requestedTtlMinutes: 240,
  status: 'pending' as const,
  requestedAt: '2026-11-29T10:00:00.000Z',
  reviewedAt: null,
  reviewedBy: null,
  decidedAt: null,
  decisionNote: '',
  grantExpiresAt: null,
};

async function requestRow() {
  const element = (await screen.findByText('payments-prod')).closest('.data-table-row');
  if (!(element instanceof HTMLElement)) throw Error('Missing request row');
  return within(element);
}

async function recordReview() {
  const row = await requestRow();
  fireEvent.click(row.getByRole('button', { name: 'Review' }));
  return screen.findByText(/Review recorded\. Approval cannot exceed/);
}

beforeEach(() => {
  actions.loadAccessRequests.mockResolvedValue({ data: [request], error: '' });
  actions.loadActiveGrants.mockResolvedValue({
    data: [{ secretId, secretName: 'payments-prod', environment: 'PROD', service: 'Checkout API', expiresAt: '2026-11-29T11:00:00.000Z' }],
    error: '',
  });
  actions.loadRequestableSecrets.mockResolvedValue({
    data: [{ id: secretId, name: 'payments-prod', environment: 'PROD', service: 'Checkout API', hasActiveGrant: false }],
    error: '',
  });
  actions.submitAccessRequest.mockResolvedValue({ message: 'Access request recorded.', error: '' });
  actions.recordAccessReview.mockResolvedValue({ message: 'Review recorded.', error: '' });
  actions.recordAccessDecision.mockResolvedValue({ message: 'Decision recorded.', error: '' });
  actions.cancelPendingAccessRequest.mockResolvedValue({ message: 'Request cancelled.', error: '' });
});

describe('ApprovalQueuePage durable decisions', () => {
  it('records review before approval and caps TTL choices at the request', async () => {
    const onToast = vi.fn();
    const onChanged = vi.fn();
    render(<ApprovalQueuePage onToast={onToast} onChanged={onChanged} />);
    await recordReview();

    expect(actions.recordAccessReview).toHaveBeenCalledWith(requestId);
    expect(screen.getAllByRole('option').map((option) => (option as HTMLOptionElement).value)).toEqual(['30', '60', '240']);
    fireEvent.change(screen.getByLabelText('Approved time-to-live'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText(/Decision note/), { target: { value: 'Approved for incident triage' } });
    fireEvent.click(screen.getByRole('button', { name: /Approve & issue grant/ }));

    await waitFor(() => expect(actions.recordAccessDecision).toHaveBeenCalledWith({
      requestId,
      approved: true,
      ttlMinutes: 30,
      note: 'Approved for incident triage',
    }));
    expect(onToast).toHaveBeenCalledWith('Decision recorded.');
    expect(onChanged).toHaveBeenCalled();
  });

  it('does not show success when durable review fails', async () => {
    actions.recordAccessReview.mockResolvedValue({ error: 'Review was not recorded.', data: null });
    const onToast = vi.fn();
    render(<ApprovalQueuePage onToast={onToast} onChanged={vi.fn()} />);
    const row = await requestRow();
    fireEvent.click(row.getByRole('button', { name: 'Review' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Review was not recorded.');
    expect(onToast).not.toHaveBeenCalled();
    expect(actions.recordAccessDecision).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Approve & issue grant/ })).not.toBeInTheDocument();
  });

  it('keeps the retry control usable when the review action rejects', async () => {
    actions.recordAccessReview.mockRejectedValue(new Error('network unavailable'));
    render(<ApprovalQueuePage onToast={vi.fn()} onChanged={vi.fn()} />);
    const row = await requestRow();
    fireEvent.click(row.getByRole('button', { name: 'Review' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to record the review. Try again.');
    expect(screen.getByRole('button', { name: 'Record review' })).toBeEnabled();
  });

  it('records a real rejection without an approval TTL', async () => {
    const onToast = vi.fn();
    render(<ApprovalQueuePage onToast={onToast} onChanged={vi.fn()} />);
    await recordReview();
    fireEvent.change(screen.getByLabelText(/Decision note/), { target: { value: 'Not required for this workload' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject request' }));

    await waitFor(() => expect(actions.recordAccessDecision).toHaveBeenCalledWith({
      requestId,
      approved: false,
      ttlMinutes: null,
      note: 'Not required for this workload',
    }));
    expect(onToast).toHaveBeenCalledWith('Decision recorded.');
  });

  it('keeps a failed decision visible and does not emit a success toast', async () => {
    actions.recordAccessDecision.mockResolvedValue({ error: 'The request changed before the decision.', data: null });
    const onToast = vi.fn();
    render(<ApprovalQueuePage onToast={onToast} onChanged={vi.fn()} />);
    await recordReview();
    fireEvent.click(screen.getByRole('button', { name: /Approve & issue grant/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The request changed before the decision.');
    expect(onToast).toHaveBeenCalledTimes(1);
    expect(onToast).toHaveBeenCalledWith('Review recorded.');
    expect(screen.getByRole('button', { name: /Approve & issue grant/ })).toBeEnabled();
  });
});

describe('RequestAccessPage durable submission', () => {
  it('submits the selected secret, purpose, and requested TTL', async () => {
    const onToast = vi.fn();
    render(<RequestAccessPage initialSecretId={secretId} onToast={onToast} onChanged={vi.fn()} />);
    const secretSelect = await screen.findByLabelText(/Secret \*/);
    expect(secretSelect).toHaveValue(secretId);
    fireEvent.change(screen.getByRole('textbox', { name: /Purpose or ticket ID/ }), { target: { value: 'PLAT-1843 debug webhook retries' } });
    fireEvent.click(screen.getByText('4 hours', { selector: 'button' }));
    fireEvent.click(screen.getByRole('button', { name: /Submit access request/ }));

    await waitFor(() => expect(actions.submitAccessRequest).toHaveBeenCalledWith({
      secretId,
      purpose: 'PLAT-1843 debug webhook retries',
      ttlMinutes: 240,
    }));
    expect(await screen.findByRole('status')).toHaveTextContent('Access request recorded.');
    expect(onToast).toHaveBeenCalledWith('Access request recorded.');
  });

  it('blocks invalid local input before calling the server action', async () => {
    render(<RequestAccessPage initialSecretId={secretId} onToast={vi.fn()} onChanged={vi.fn()} />);
    await screen.findByLabelText(/Secret \*/);
    fireEvent.change(screen.getByRole('textbox', { name: /Purpose or ticket ID/ }), { target: { value: 'tiny' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit access request/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Purpose must be 5–120 characters');
    expect(actions.submitAccessRequest).not.toHaveBeenCalled();
  });

  it('shows transport failures without claiming the request was recorded', async () => {
    actions.submitAccessRequest.mockRejectedValue(new Error('network unavailable'));
    const onToast = vi.fn();
    render(<RequestAccessPage initialSecretId={secretId} onToast={onToast} onChanged={vi.fn()} />);
    await screen.findByLabelText(/Secret \*/);
    fireEvent.change(screen.getByRole('textbox', { name: /Purpose or ticket ID/ }), { target: { value: 'PLAT-1843 debug webhook retries' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit access request/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to record the access request. Try again.');
    expect(onToast).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Submit access request/ })).toBeEnabled();
  });
});

describe('RequestHistoryPage durable cancellation', () => {
  it('cancels the selected pending request through the server action', async () => {
    const onToast = vi.fn();
    render(<RequestHistoryPage onToast={onToast} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(actions.cancelPendingAccessRequest).toHaveBeenCalledWith(requestId));
    expect(onToast).toHaveBeenCalledWith('Request cancelled.');
  });

  it('keeps cancellation errors visible and omits success feedback', async () => {
    actions.cancelPendingAccessRequest.mockResolvedValue({ error: 'Only a pending request can be cancelled.', data: null });
    const onToast = vi.fn();
    render(<RequestHistoryPage onToast={onToast} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Only a pending request can be cancelled.');
    expect(onToast).not.toHaveBeenCalled();
  });
});

describe('MyActiveLeasesPage navigation', () => {
  it('opens the directory and carries the grant secret into a renewal request', async () => {
    const onOpenDirectory = vi.fn();
    const onRequestAccess = vi.fn();
    render(<MyActiveLeasesPage onOpenDirectory={onOpenDirectory} onRequestAccess={onRequestAccess} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open in directory' }));
    fireEvent.click(screen.getByRole('button', { name: 'Request access renewal' }));

    expect(onOpenDirectory).toHaveBeenCalledOnce();
    expect(onRequestAccess).toHaveBeenCalledWith(secretId);
  });
});
