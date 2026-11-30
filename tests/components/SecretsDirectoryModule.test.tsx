import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SecretsDirectoryModule from '@/components/SecretsDirectoryModule';

const actions = vi.hoisted(() => ({
  listSecrets: vi.fn(),
  revealSecret: vi.fn(),
  rotateSecret: vi.fn(),
  deleteSecret: vi.fn(),
}));

vi.mock('@/app/secrets-directory/actions', () => actions);

const rows = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'owner-secret',
    owner_id: 'owner-user',
    version: 1,
    updated_at: '2026-11-29T10:00:00.000Z',
    secret_type: 'API Key',
    environment: 'PROD',
    service: 'Checkout Service',
    rotation_policy: '30 Days',
    access_count: 2,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'shared-secret',
    owner_id: 'another-user',
    version: 3,
    updated_at: '2026-11-28T10:00:00.000Z',
    secret_type: 'Password',
    environment: 'DEV',
    service: 'Worker Service',
    rotation_policy: '90 Days',
    access_count: 5,
  },
];

function renderDirectory(userId = 'owner-user', canProvision = true) {
  const onTriggerToast = vi.fn();
  const view = render(
    <SecretsDirectoryModule
      userId={userId}
      canProvision={canProvision}
      onNavigateToProvision={vi.fn()}
      onTriggerToast={onTriggerToast}
    />,
  );
  return { ...view, onTriggerToast };
}

function secretRow(name: string) {
  const element = screen.getByText(name).closest('.data-table-row');
  if (!(element instanceof HTMLElement)) throw new Error(`Missing row for ${name}`);
  return within(element);
}

async function openSecret(name: string) {
  fireEvent.click(secretRow(name).getByRole('button', { name: 'Inspect' }));
  return screen.findByRole('heading', { name });
}

beforeEach(() => {
  actions.listSecrets.mockResolvedValue({ data: rows, error: '' });
  actions.revealSecret.mockResolvedValue({ value: 'revealed-test-value', error: '' });
  actions.rotateSecret.mockResolvedValue({ message: 'Re-encrypted', error: '' });
  actions.deleteSecret.mockResolvedValue({ message: 'Deleted', error: '' });
});

afterEach(() => vi.useRealTimers());

describe('SecretsDirectoryModule', () => {
  it('shows mutation controls only for records owned by the current team lead', async () => {
    renderDirectory();
    await screen.findByText('owner-secret');
    expect(secretRow('owner-secret').getByRole('button', { name: 'Re-encrypt' })).toBeInTheDocument();
    expect(secretRow('shared-secret').queryByRole('button', { name: 'Re-encrypt' })).not.toBeInTheDocument();

    await openSecret('owner-secret');
    expect(screen.getByRole('button', { name: 'Re-encrypt Stored Value' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.getByText('AES-256-GCM envelope (server-side)')).toBeInTheDocument();
    expect(screen.queryByText(/SHA-256/i)).not.toBeInTheDocument();
  });

  it('makes another owner’s record read-only even when provisioning is allowed', async () => {
    renderDirectory();
    await screen.findByText('shared-secret');
    await openSecret('shared-secret');

    expect(screen.getByText(/Read-only access/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Re-encrypt Stored Value' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(actions.rotateSecret).not.toHaveBeenCalled();
    expect(actions.deleteSecret).not.toHaveBeenCalled();
  });

  it('does not show owner mutation controls to a user without provisioning capability', async () => {
    renderDirectory('owner-user', false);
    await screen.findByText('owner-secret');
    expect(secretRow('owner-secret').queryByRole('button', { name: 'Re-encrypt' })).not.toBeInTheDocument();
  });

  it('clears revealed plaintext when the window loses focus', async () => {
    renderDirectory();
    await screen.findByText('owner-secret');
    await openSecret('owner-secret');
    fireEvent.click(screen.getByRole('button', { name: 'Reveal Payload' }));
    expect(await screen.findByText('revealed-test-value')).toBeInTheDocument();

    fireEvent.blur(window);
    expect(screen.queryByText('revealed-test-value')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reveal Payload' })).toBeInTheDocument();
  });

  it('restarts the ten-second auto-mask timer on a fresh reveal', async () => {
    renderDirectory();
    await screen.findByText('owner-secret');
    vi.useFakeTimers();
    fireEvent.click(secretRow('owner-secret').getByRole('button', { name: 'Inspect' }));
    expect(screen.getByRole('heading', { name: 'owner-secret' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reveal Payload' }));
    await act(async () => {});
    expect(screen.getByText('revealed-test-value')).toBeInTheDocument();
    for (let second = 0; second < 9; second += 1) {
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    }
    expect(screen.getByText('revealed-test-value')).toBeInTheDocument();
    expect(screen.getByText(/Auto-mask in 1s/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide Value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reveal Payload' }));
    await act(async () => {});
    for (let second = 0; second < 9; second += 1) {
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    }
    expect(screen.getByText('revealed-test-value')).toBeInTheDocument();
    expect(screen.getByText(/Auto-mask in 1s/)).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.getByText(/Auto-mask in 0s/)).toBeInTheDocument();
    for (let flush = 0; flush < 3; flush += 1) {
      await act(async () => { await vi.runOnlyPendingTimersAsync(); });
    }
    expect(screen.queryByText('revealed-test-value')).not.toBeInTheDocument();
  });

  it('ignores a late reveal response after the inspection is closed', async () => {
    let resolveReveal: ((value: { value: string; error: string }) => void) | undefined;
    actions.revealSecret.mockReturnValue(new Promise((resolve) => { resolveReveal = resolve; }));
    const { onTriggerToast } = renderDirectory();
    await screen.findByText('owner-secret');
    await openSecret('owner-secret');
    fireEvent.click(screen.getByRole('button', { name: 'Reveal Payload' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    await act(async () => resolveReveal?.({ value: 'late-secret-value', error: '' }));
    expect(screen.queryByText('late-secret-value')).not.toBeInTheDocument();
    expect(onTriggerToast).not.toHaveBeenCalledWith(expect.stringContaining('Plaintext decrypted'));
  });

  it('renders the local XSS vector as text without creating a database record', async () => {
    const { container } = renderDirectory();
    await screen.findByText('owner-secret');
    fireEvent.click(screen.getByRole('button', { name: /alert\(1\)/ }));

    expect(await screen.findByText(/This demonstration is not a browser-wide XSS certification/)).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(actions.listSecrets).toHaveBeenCalledTimes(1);
  });
});
