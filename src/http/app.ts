import Fastify, { type FastifyInstance } from 'fastify';
import { z, ZodError } from 'zod';
import { Marketplace } from '../app/marketplace.js';
import { DomainError } from '../domain/model.js';
import { verify } from '../domain/webhooks.js';

const niche = z.enum(['gaming', 'anime', 'beauty', 'fitness', 'tech', 'food', 'travel']);
const platform = z.enum(['youtube', 'tiktok', 'instagram']);
const cents = z.number().int().nonnegative();

const CreatorBody = z.object({
  handle: z.string().min(2).max(40),
  niches: z.array(niche).min(1).max(3),
  platform,
  followers: z.number().int().nonnegative(),
  engagementRate: z.number().min(0).max(1),
  rateCents: cents,
  country: z.string().length(2),
});

const CampaignBody = z.object({
  brand: z.string().min(2).max(80),
  title: z.string().min(3).max(120),
  brief: z.string().max(2000).default(''),
  niche,
  platforms: z.array(platform).min(1),
  minFollowers: z.number().int().nonnegative().default(0),
  budgetCents: cents.positive(),
  countries: z.array(z.string().length(2)).default([]),
});

const DealBody = z.object({ campaignId: z.string(), creatorId: z.string(), priceCents: cents.positive() });
const DeliverBody = z.object({ url: z.string().url() });
const PaymentEvent = z.object({
  id: z.string().min(1),
  type: z.enum(['escrow.succeeded', 'payout.succeeded']),
  dealId: z.string(),
});

const statusFor: Record<DomainError['code'], number> = {
  not_found: 404,
  invalid_transition: 409,
  conflict: 409,
  over_budget: 422,
  not_eligible: 422,
};

export interface AppOptions {
  marketplace: Marketplace;
  webhookSecret: string;
  nowUnix?: () => number;
}

export function buildApp({ marketplace: m, webhookSecret, nowUnix = () => Math.floor(Date.now() / 1000) }: AppOptions): FastifyInstance {
  const app = Fastify({ logger: false });

  // Keep the raw body of webhooks: the signature is computed on the exact bytes.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    (req as unknown as { rawBody: string }).rawBody = body as string;
    try {
      done(null, body === '' ? {} : JSON.parse(body as string));
    } catch {
      done(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }), undefined);
    }
  });

  // One error format for the whole API (RFC 7807 style).
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ status: 400, title: 'Invalid request', errors: err.flatten().fieldErrors });
    }
    if (err instanceof DomainError) {
      return reply.status(statusFor[err.code]).send({ status: statusFor[err.code], title: err.message, code: err.code });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    return reply.status(status).send({ status, title: status === 500 ? 'Internal error' : (err as Error).message });
  });

  app.get('/health', async () => ({ ok: true }));

  app.post('/creators', async (req, reply) => reply.status(201).send(m.addCreator(CreatorBody.parse(req.body))));
  app.post('/campaigns', async (req, reply) => reply.status(201).send(m.addCampaign(CampaignBody.parse(req.body))));

  app.get<{ Params: { id: string }; Querystring: { limit?: string } }>('/campaigns/:id/matches', async (req) => {
    const limit = Math.min(Number(req.query.limit ?? 10) || 10, 50);
    return { campaignId: req.params.id, remainingBudgetCents: m.remainingBudget(req.params.id), matches: m.matches(req.params.id, limit) };
  });

  app.post('/deals', async (req, reply) => {
    const body = DealBody.parse(req.body);
    return reply.status(201).send(m.propose(body.campaignId, body.creatorId, body.priceCents));
  });
  app.get<{ Params: { id: string } }>('/deals/:id', async (req) => ({ ...m.deal(req.params.id), ledger: m.entries(req.params.id) }));
  app.post<{ Params: { id: string } }>('/deals/:id/accept', async (req) => m.accept(req.params.id));
  app.post<{ Params: { id: string } }>('/deals/:id/deliver', async (req) => m.deliver(req.params.id, DeliverBody.parse(req.body).url));
  app.post<{ Params: { id: string } }>('/deals/:id/request-changes', async (req) => m.requestChanges(req.params.id));
  app.post<{ Params: { id: string } }>('/deals/:id/approve', async (req) => m.approve(req.params.id));
  app.post<{ Params: { id: string } }>('/deals/:id/cancel', async (req) => m.cancel(req.params.id));

  // Payment provider callback: signature first, then idempotent processing.
  app.post('/webhooks/payments', async (req, reply) => {
    const raw = (req as unknown as { rawBody?: string }).rawBody ?? '';
    const check = verify(raw, req.headers['x-signature'] as string | undefined, webhookSecret, nowUnix());
    if (!check.ok) return reply.status(400).send({ status: 400, title: `Rejected webhook: ${check.reason}` });

    const result = m.applyPaymentEvent(PaymentEvent.parse(req.body));
    return reply.status(200).send({ received: true, applied: result.applied, status: result.deal.status });
  });

  return app;
}
