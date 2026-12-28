import { describe, expect, it } from 'vitest';
import { Marketplace } from '../src/app/marketplace.js';
import { sign } from '../src/domain/webhooks.js';
import { buildApp } from '../src/http/app.js';
import { seed } from '../src/seed.js';

const SECRET = 'whsec_api_test_secret';
const NOW = 1_800_000_000;

function setup() {
  const marketplace = new Marketplace(1000);
  const campaign = seed(marketplace);
  const app = buildApp({ marketplace, webhookSecret: SECRET, nowUnix: () => NOW });
  return { app, campaign };
}

async function webhook(app: ReturnType<typeof buildApp>, event: object, signature?: string) {
  const payload = JSON.stringify(event);
  return app.inject({
    method: 'POST',
    url: '/webhooks/payments',
    payload,
    headers: { 'content-type': 'application/json', 'x-signature': signature ?? sign(payload, SECRET, NOW) },
  });
}

describe('HTTP API', () => {
  it('returns explained matches for a campaign', async () => {
    const { app, campaign } = setup();
    const res = await app.inject(`/campaigns/${campaign.id}/matches`);
    const body = res.json();

    expect(res.statusCode).toBe(200);
    expect(body.matches.length).toBeGreaterThan(0);
    expect(body.matches.every((m: { creator: { niches: string[] } }) => m.creator.niches.includes('anime'))).toBe(true);
    expect(body.matches[0].reasons.length).toBeGreaterThan(0);
  });

  it('validates input with field-level errors', async () => {
    const { app } = setup();
    const res = await app.inject({ method: 'POST', url: '/campaigns', payload: { brand: 'X', niche: 'cooking', budgetCents: -5 } });
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.json().errors)).toEqual(expect.arrayContaining(['brand', 'niche', 'budgetCents', 'title', 'platforms']));
  });

  it('runs a full deal through signed webhooks', async () => {
    const { app, campaign } = setup();
    const top = (await app.inject(`/campaigns/${campaign.id}/matches`)).json().matches[0].creator;

    const deal = (await app.inject({ method: 'POST', url: '/deals', payload: { campaignId: campaign.id, creatorId: top.id, priceCents: 120_000 } })).json();
    await app.inject({ method: 'POST', url: `/deals/${deal.id}/accept` });
    expect((await webhook(app, { id: 'evt_a', type: 'escrow.succeeded', dealId: deal.id })).json().status).toBe('funded');

    await app.inject({ method: 'POST', url: `/deals/${deal.id}/deliver`, payload: { url: 'https://youtu.be/abc' } });
    await app.inject({ method: 'POST', url: `/deals/${deal.id}/approve` });
    const paid = await webhook(app, { id: 'evt_b', type: 'payout.succeeded', dealId: deal.id });
    expect(paid.json()).toEqual({ received: true, applied: true, status: 'paid' });

    const final = (await app.inject(`/deals/${deal.id}`)).json();
    expect(final.ledger.map((e: { kind: string }) => e.kind)).toEqual(['escrow_in', 'creator_payout', 'platform_fee']);
  });

  it('rejects unsigned or forged webhooks', async () => {
    const { app } = setup();
    const res = await webhook(app, { id: 'evt_z', type: 'escrow.succeeded', dealId: 'dl_x' }, 't=1800000000,v1=deadbeef');
    expect(res.statusCode).toBe(400);
    expect(res.json().title).toMatch(/signature/);
  });

  it('maps business errors to the right status codes', async () => {
    const { app, campaign } = setup();
    expect((await app.inject({ method: 'POST', url: '/deals/dl_nope/approve' })).statusCode).toBe(404);

    const top = (await app.inject(`/campaigns/${campaign.id}/matches`)).json().matches[0].creator;
    const deal = (await app.inject({ method: 'POST', url: '/deals', payload: { campaignId: campaign.id, creatorId: top.id, priceCents: 100_000 } })).json();
    expect((await app.inject({ method: 'POST', url: `/deals/${deal.id}/approve` })).statusCode).toBe(409);

    const over = await app.inject({ method: 'POST', url: '/deals', payload: { campaignId: campaign.id, creatorId: 'cr_x', priceCents: 1 } });
    expect(over.statusCode).toBe(404);
  });
});
