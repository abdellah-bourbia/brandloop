import { describe, expect, it } from 'vitest';
import { Marketplace } from '../src/app/marketplace.js';
import { canTransition } from '../src/domain/deals.js';
import { rankCreators } from '../src/domain/matching.js';
import type { Campaign, Creator } from '../src/domain/model.js';
import { split } from '../src/domain/payouts.js';
import { sign, verify } from '../src/domain/webhooks.js';
import { seed } from '../src/seed.js';

const fixedClock = { now: () => new Date('2027-01-05T10:00:00Z') };

function setup() {
  const m = new Marketplace(1000, fixedClock); // 10% platform fee
  const campaign = seed(m);
  const top = m.matches(campaign.id)[0]!.creator;
  return { m, campaign, top };
}

describe('matching', () => {
  const campaign: Campaign = {
    id: 'cp', brand: 'B', title: 'T', brief: '', niche: 'anime', platforms: ['tiktok'],
    minFollowers: 10_000, budgetCents: 100_000, countries: ['FR'],
  };
  const base: Creator = { id: 'x', handle: '@x', niches: ['anime'], platform: 'tiktok', followers: 50_000, engagementRate: 0.04, rateCents: 30_000, country: 'FR' };

  it('applies every hard filter', () => {
    const rejected: Creator[] = [
      { ...base, id: '1', niches: ['beauty'] },
      { ...base, id: '2', platform: 'youtube' },
      { ...base, id: '3', followers: 5_000 },
      { ...base, id: '4', country: 'US' },
      { ...base, id: '5', rateCents: 200_000 },
    ];
    expect(rankCreators(campaign, rejected)).toEqual([]);
  });

  it('prefers engagement over raw reach', () => {
    const big = { ...base, id: 'big', handle: '@big', followers: 900_000, engagementRate: 0.008 };
    const engaged = { ...base, id: 'eng', handle: '@engaged', followers: 60_000, engagementRate: 0.07 };
    expect(rankCreators(campaign, [big, engaged])[0]!.creator.handle).toBe('@engaged');
  });

  it('explains every suggestion', () => {
    const [match] = rankCreators(campaign, [base]);
    expect(match!.reasons.join(' ')).toMatch(/engagement/);
    expect(match!.score).toBeGreaterThan(0);
    expect(match!.score).toBeLessThanOrEqual(100);
  });
});

describe('payout split', () => {
  it('always adds up to the price, rounding for the creator', () => {
    for (const price of [0, 1, 99, 12_345, 999_999]) {
      const { creatorCents, feeCents } = split(price, 1000);
      expect(creatorCents + feeCents).toBe(price);
      expect(creatorCents).toBeGreaterThanOrEqual(price * 0.9);
    }
    expect(split(12_345, 1000)).toEqual({ creatorCents: 11_111, feeCents: 1_234 });
  });

  it('refuses floats and absurd fees', () => {
    expect(() => split(10.5, 1000)).toThrow();
    expect(() => split(100, 20_000)).toThrow();
  });
});

describe('deal lifecycle', () => {
  it('only allows the documented transitions', () => {
    expect(canTransition('proposed', 'accepted')).toBe(true);
    expect(canTransition('proposed', 'paid')).toBe(false);
    expect(canTransition('delivered', 'paid')).toBe(false); // must be approved first
    expect(canTransition('paid', 'cancelled')).toBe(false);
  });

  it('runs end to end and the escrow balance ends at zero', () => {
    const { m, campaign, top } = setup();
    const deal = m.propose(campaign.id, top.id, 150_000);
    m.accept(deal.id);
    m.applyPaymentEvent({ id: 'evt_1', type: 'escrow.succeeded', dealId: deal.id });
    expect(m.balance(deal.id)).toBe(150_000);

    m.deliver(deal.id, 'https://tiktok.com/@x/video/1');
    m.approve(deal.id);
    m.applyPaymentEvent({ id: 'evt_2', type: 'payout.succeeded', dealId: deal.id });

    expect(m.deal(deal.id).status).toBe('paid');
    expect(m.balance(deal.id)).toBe(0);
    expect(m.entries(deal.id).find((e) => e.kind === 'platform_fee')!.amountCents).toBe(-15_000);
  });

  it('cannot pay a deal that was never delivered', () => {
    const { m, campaign, top } = setup();
    const deal = m.propose(campaign.id, top.id, 100_000);
    m.accept(deal.id);
    expect(() => m.applyPaymentEvent({ id: 'evt_x', type: 'payout.succeeded', dealId: deal.id })).toThrow(/cannot become paid/);
  });

  it('refunds the brand when a funded deal is cancelled', () => {
    const { m, campaign, top } = setup();
    const deal = m.propose(campaign.id, top.id, 100_000);
    m.accept(deal.id);
    m.applyPaymentEvent({ id: 'evt_f', type: 'escrow.succeeded', dealId: deal.id });
    m.cancel(deal.id);
    expect(m.balance(deal.id)).toBe(0);
    expect(m.remainingBudget(campaign.id)).toBe(campaign.budgetCents);
  });

  it('never overspends the campaign budget', () => {
    const { m, campaign } = setup();
    const [a, b] = m.matches(campaign.id);
    m.propose(campaign.id, a!.creator.id, 300_000);
    expect(() => m.propose(campaign.id, b!.creator.id, 150_000)).toThrow(/left on this campaign/);
  });

  it('refuses a second open deal for the same creator', () => {
    const { m, campaign, top } = setup();
    m.propose(campaign.id, top.id, 50_000);
    expect(() => m.propose(campaign.id, top.id, 50_000)).toThrow(/already has an open deal/);
  });

  it('applies a duplicated payment event only once', () => {
    const { m, campaign, top } = setup();
    const deal = m.propose(campaign.id, top.id, 100_000);
    m.accept(deal.id);
    const first = m.applyPaymentEvent({ id: 'evt_dup', type: 'escrow.succeeded', dealId: deal.id });
    const again = m.applyPaymentEvent({ id: 'evt_dup', type: 'escrow.succeeded', dealId: deal.id });
    expect([first.applied, again.applied]).toEqual([true, false]);
    expect(m.balance(deal.id)).toBe(100_000);
  });
});

describe('webhook signatures', () => {
  const secret = 'whsec_test_secret_123';
  const body = '{"id":"evt_1"}';

  it('accepts a valid signature and rejects tampering or replays', () => {
    const header = sign(body, secret, 1_000);
    expect(verify(body, header, secret, 1_010)).toEqual({ ok: true });
    expect(verify(body.replace('1', '2'), header, secret, 1_010).ok).toBe(false);
    expect(verify(body, header, 'other-secret', 1_010).ok).toBe(false);
    expect(verify(body, header, secret, 1_000 + 3_600)).toEqual({ ok: false, reason: 'timestamp outside tolerance (replay?)' });
    expect(verify(body, undefined, secret, 1_010).ok).toBe(false);
  });
});
