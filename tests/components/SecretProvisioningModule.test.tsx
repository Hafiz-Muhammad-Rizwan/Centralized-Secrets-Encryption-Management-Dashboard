import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SecretProvisioningModule from '@/components/SecretProvisioningModule';
import { MAX_SECRET_VALUE_BYTES, SECRET_TYPES } from '@/lib/security/secret-input';

const actions = vi.hoisted(() => ({
  provisionSecret: vi.fn(),
  getRecentProvisions: vi.fn(),
}));

vi.mock('@/app/provision-secret/actions', () => actions);

function renderProvisioning() {
  const onSecretAdded = vi.fn();
  const onTriggerToast = vi.fn();
  const view = render(
    <SecretProvisioningModule
      onSecretAdded={onSecretAdded}
      onNavigateToDirectory={vi.fn()}
      onTriggerToast={onTriggerToast}
    />,
  );
  return { ...view, onSecretAdded, onTriggerToast };
}

function fillRequiredFields(value: string) {
  fireEvent.change(screen.getByPlaceholderText('e.g. payment-gateway-api-key'), {
    target: { value: 'checkout-api-key' },
  });
  fireEvent.change(screen.getByPlaceholderText('e.g. Checkout Service, Payment Gateway'), {
    target: { value: 'Checkout Service' },
  });
  fireEvent.change(screen.getByPlaceholderText('Enter secret payload or password (min 8 chars)'), {
    target: { value },
  });
}

beforeEach(() => {
  actions.getRecentProvisions.mockResolvedValue({ data: [], error: '' });
  actions.provisionSecret.mockResolvedValue({
    data: { id: '11111111-1111-4111-8111-111111111111', name: 'checkout-api-key', version: 1 },
    error: '',
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('SecretProvisioningModule', () => {
  it('starts without plaintext and exposes the shared secret classifications', () => {
    renderProvisioning();
    expect(screen.getByPlaceholderText('Enter secret payload or password (min 8 chars)')).toHaveValue('');
    const classification = screen.getByRole('combobox', { name: /Classification/ });
    expect(within(classification).getAllByRole('option')).toHaveLength(SECRET_TYPES.length);
    expect(within(classification).getByRole('option', { name: 'IAM Key' })).toBeInTheDocument();
    expect(within(classification).getByRole('option', { name: 'API Token' })).toBeInTheDocument();
  });

  it('rejects the known demo placeholder before calling the server action', async () => {
    renderProvisioning();
    fillRequiredFields('DEMO_ONLY_NOT_A_CREDENTIAL');
    fireEvent.click(screen.getByRole('button', { name: 'Provision & Encrypt Secret' }));

    expect(await screen.findByText(/demo placeholder is not a credential/)).toBeInTheDocument();
    expect(actions.provisionSecret).not.toHaveBeenCalled();
  });

  it('provisions validated input and does not retain plaintext in the new record or form', async () => {
    const { onSecretAdded } = renderProvisioning();
    fillRequiredFields('  live-test-credential  ');
    fireEvent.click(screen.getByRole('button', { name: 'Provision & Encrypt Secret' }));

    await waitFor(() => expect(actions.provisionSecret).toHaveBeenCalledTimes(1));
    expect(actions.provisionSecret).toHaveBeenCalledWith({
      name: 'checkout-api-key',
      value: 'live-test-credential',
      type: 'API Key',
      env: 'PROD',
      service: 'Checkout Service',
      rotationPolicy: '30 Days',
    });
    expect(onSecretAdded).toHaveBeenCalledWith(expect.objectContaining({ plainValue: '' }));
    expect(screen.getByPlaceholderText('Enter secret payload or password (min 8 chars)')).toHaveValue('');
    expect(screen.getByText(/Plaintext is not retained after provisioning/)).toBeInTheDocument();
  });

  it('rejects imported content over the UTF-8 payload limit without truncating it', async () => {
    const { container } = renderProvisioning();
    const oversizedPayload = 'x'.repeat(MAX_SECRET_VALUE_BYTES + 1);
    const file = new File([oversizedPayload], 'oversized.txt', { type: 'text/plain' });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText(/Imported content exceeds the 8,192-byte secret payload limit/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter secret payload or password (min 8 chars)')).toHaveValue('');
    expect(screen.getByText(/Nothing was imported/)).toBeInTheDocument();
  });

  it('ignores stale file reads after a newer file is selected', async () => {
    type Reader = {
      result: string | null;
      aborted: boolean;
      onload: ((event: unknown) => void) | null;
      onloadend: (() => void) | null;
      abort: () => void;
      readAsText: (file: File) => void;
      complete: (value: string) => void;
    };
    const readers: Reader[] = [];
    class ControlledFileReader implements Reader {
      result: string | null = null;
      aborted = false;
      onload: ((event: unknown) => void) | null = null;
      onloadend: (() => void) | null = null;
      constructor() { readers.push(this); }
      abort() { this.aborted = true; }
      readAsText() {}
      complete(value: string) {
        this.result = value;
        this.onload?.({ target: this });
        this.onloadend?.();
      }
    }
    vi.stubGlobal('FileReader', ControlledFileReader);
    const { container } = renderProvisioning();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const first = new File(['first-value'], 'first.txt', { type: 'text/plain' });
    const second = new File(['second-value'], 'second.txt', { type: 'text/plain' });

    fireEvent.change(input, { target: { files: [first] } });
    fireEvent.change(input, { target: { files: [second] } });
    expect(readers[0].aborted).toBe(true);
    readers[0].complete('stale-secret-value');
    expect(screen.getByPlaceholderText('Enter secret payload or password (min 8 chars)')).toHaveValue('');
    act(() => readers[1].complete('fresh-secret-value'));
    expect(screen.getByPlaceholderText('Enter secret payload or password (min 8 chars)')).toHaveValue('fresh-secret-value');
  });
});
