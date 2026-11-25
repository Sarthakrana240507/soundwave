import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';

const ent = (o: object = {}) => ({ offlineDownloads: false, maxAudioQuality: 'normal', skipsPerHour: 6, showAds: true, exclusiveContent: false, listeningRoomsHost: false, ...o });
const USD_PLANS = [
  { id: 'free', label: 'Free', priceMonthlyUsd: 0, entitlements: ent() },
  { id: 'premium', label: 'Premium', priceMonthlyUsd: 9.99, entitlements: ent({ offlineDownloads: true, skipsPerHour: null, showAds: false }) },
  { id: 'family', label: 'Family', priceMonthlyUsd: 14.99, entitlements: ent({ offlineDownloads: true, skipsPerHour: null, showAds: false }) },
];
let PLANS: typeof USD_PLANS = USD_PLANS;
let me: object;

vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, get: vi.fn(async (url: string) => ({ success: true, data: url.includes('/plans') ? PLANS : me })), send: vi.fn() };
});

import { send } from '@/lib/api';
import Premium from '@/pages/Premium';

const assign = vi.fn();
const mount = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><Premium /></MemoryRouter></QueryClientProvider>);
};
const card = (name: string) => screen.getByRole('region', { name });

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, 'location', { value: { ...window.location, assign }, writable: true });
  me = { plan: 'free', entitlements: ent(), checkoutPlans: ['premium'], subscription: null };
});

describe('Premium page', () => {
  it('offers Subscribe only for plans the server says can really be bought', async () => {
    mount();
    await screen.findByRole('region', { name: 'Premium' });
    expect(await screen.findByRole('button', { name: 'Subscribe' })).toBeEnabled();
    const family = card('Family').querySelector('button')!;
    expect(family).toBeDisabled();
    expect(family).toHaveTextContent('Not available yet');
  });

  it('when payments are off entirely, nothing offers a purchase', async () => {
    me = { plan: 'free', entitlements: ent(), checkoutPlans: [], subscription: null };
    mount();
    await screen.findByRole('region', { name: 'Premium' });
    await waitFor(() => expect(card('Premium').querySelector('button')).toHaveTextContent('Not available yet'));
    expect(screen.queryByRole('button', { name: 'Subscribe' })).not.toBeInTheDocument();
  });

  it('Subscribe asks the server for a checkout (sending only the plan) and sends the browser there', async () => {
    vi.mocked(send).mockResolvedValue({ success: true, data: { url: 'https://checkout.stripe.com/c/pay/cs_1' } } as never);
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Subscribe' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_1'));
    expect(send).toHaveBeenCalledWith('post', '/subscriptions/checkout', { plan: 'premium' });
  });

  it('a server refusal keeps the user on the page with the button usable again', async () => {
    vi.mocked(send).mockRejectedValue(new ApiError(503, 'PAYMENTS_NOT_CONFIGURED', 'Payments are not available right now'));
    mount();
    const btn = await screen.findByRole('button', { name: 'Subscribe' });
    await userEvent.click(btn);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled());
    expect(assign).not.toHaveBeenCalled();
  });

  it('a paying subscriber manages billing through the provider portal, and cannot start a second subscription', async () => {
    me = { plan: 'premium', entitlements: ent({ offlineDownloads: true }), checkoutPlans: ['premium', 'family'], subscription: { status: 'active', currentPeriodEnd: '2030-01-01T00:00:00.000Z' } };
    vi.mocked(send).mockResolvedValue({ success: true, data: { url: 'https://billing.stripe.com/p/session/x' } } as never);
    mount();
    const manage = await screen.findByRole('button', { name: 'Manage billing' });
    expect(card('Family').querySelector('button')).toBeDisabled();
    await userEvent.click(manage);
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://billing.stripe.com/p/session/x'));
    expect(send).toHaveBeenCalledWith('post', '/subscriptions/portal', {});
  });

  describe('with Razorpay (rupees, no billing portal)', () => {
    afterEach(() => { PLANS = USD_PLANS; });
    beforeEach(() => {
      PLANS = USD_PLANS.map((p) => ({ ...p, currency: 'INR', priceMonthly: ({ free: 0, premium: 119, family: 179 } as Record<string, number>)[p.id] })) as typeof USD_PLANS;
    });

    it('says so plainly when the payments are a demo', async () => {
      me = { plan: 'free', entitlements: ent(), checkoutPlans: ['premium'], billing: { demo: true, provider: 'razorpay', currency: 'INR', manage: 'cancel' }, subscription: null };
      mount();
      expect(await screen.findByRole('note')).toHaveTextContent(/simulated.*no money moves/i);
    });

    it('shows no demo notice for real payments', async () => {
      me = { plan: 'free', entitlements: ent(), checkoutPlans: ['premium'], billing: { demo: false, provider: 'razorpay', currency: 'INR', manage: 'cancel' }, subscription: null };
      mount();
      await screen.findByRole('region', { name: 'Premium' });
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
    });

    it('shows prices in rupees', async () => {
      me = { plan: 'free', entitlements: ent(), checkoutPlans: ['premium'], billing: { provider: 'razorpay', currency: 'INR', manage: 'cancel' }, subscription: null };
      mount();
      await screen.findByRole('region', { name: 'Premium' });
      expect(card('Premium')).toHaveTextContent('₹119');
      expect(card('Family')).toHaveTextContent('₹179');
      expect(card('Premium')).not.toHaveTextContent('$');
    });

    it('a subscriber gets "Cancel subscription" (not a portal), after a confirmation, and is told the plan runs to the period end', async () => {
      me = { plan: 'premium', entitlements: ent(), checkoutPlans: ['premium'], billing: { provider: 'razorpay', currency: 'INR', manage: 'cancel' }, subscription: { status: 'active', currentPeriodEnd: '2030-01-01T00:00:00.000Z' } };
      vi.mocked(send).mockResolvedValue({ success: true, data: { cancelsAt: null } } as never);
      const confirm = vi.spyOn(window, 'confirm');
      mount();
      expect(screen.queryByRole('button', { name: 'Manage billing' })).not.toBeInTheDocument();
      const cancel = await screen.findByRole('button', { name: 'Cancel subscription' });
      confirm.mockReturnValueOnce(false);
      await userEvent.click(cancel);
      expect(send).not.toHaveBeenCalled(); // declined: nothing happens
      confirm.mockReturnValueOnce(true);
      await userEvent.click(cancel);
      await waitFor(() => expect(send).toHaveBeenCalledWith('post', '/subscriptions/cancel', {}));
      expect(confirm.mock.calls.at(-1)![0]).toMatch(/keep it until/);
      confirm.mockRestore();
    });

    it('once cancellation is scheduled the button is replaced by when the plan ends', async () => {
      me = { plan: 'premium', entitlements: ent(), checkoutPlans: ['premium'], billing: { provider: 'razorpay', currency: 'INR', manage: 'cancel' }, subscription: { status: 'active', currentPeriodEnd: '2030-01-01T00:00:00.000Z', cancelsAtPeriodEnd: true } };
      mount();
      const done = await screen.findByRole('button', { name: /^Ends / });
      expect(done).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Cancel subscription' })).not.toBeInTheDocument();
    });
  });

  it('a comped plan (no paid subscription) just shows "Current plan"', async () => {
    me = { plan: 'premium', entitlements: ent(), checkoutPlans: ['premium'], subscription: null };
    mount();
    expect(await screen.findByRole('button', { name: 'Current plan' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Manage billing' })).not.toBeInTheDocument();
  });
});
