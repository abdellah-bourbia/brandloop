import { randomUUID } from 'node:crypto';
import { transition } from '../domain/deals.js';
import { rankCreators, type Match } from '../domain/matching.js';
import { DomainError, type Campaign, type Creator, type Deal, type LedgerEntry } from '../domain/model.js';
import { split } from '../domain/payouts.js';

export interface Clock {
  now(): Date;
}

/**
 * Application service: every business rule goes through here, so the HTTP
 * layer stays thin and the rules are tested without a server.
 * Storage is in memory; swapping in Postgres means implementing the same maps.
 */
export class Marketplace {
  private readonly creators = new Map<string, Creator>();
  private readonly campaigns = new Map<string, Campaign>();
  private readonly deals = new Map<string, Deal>();
  private readonly ledger: LedgerEntry[] = [];
  /** Payment events already applied: the provider may send the same one twice. */
  private readonly processedEvents = new Set<string>();

  constructor(
    private readonly feeBps: number,
    private readonly clock: Clock = { now: () => new Date() },
  ) {}

  addCreator(input: Omit<Creator, 'id'>): Creator {
    const creator = { ...input, id: `cr_${randomUUID().slice(0, 8)}` };
    this.creators.set(creator.id, creator);
    return creator;
  }

  addCampaign(input: Omit<Campaign, 'id'>): Campaign {
    const campaign = { ...input, id: `cp_${randomUUID().slice(0, 8)}` };
    this.campaigns.set(campaign.id, campaign);
    return campaign;
  }

  campaign(id: string): Campaign {
    return this.get(this.campaigns, id, 'Campaign');
  }

  deal(id: string): Deal {
    return this.get(this.deals, id, 'Deal');
  }

  matches(campaignId: string, limit?: number): Match[] {
    return rankCreators(this.campaign(campaignId), [...this.creators.values()], limit);
  }

  /** Budget still free: total minus every deal that is not cancelled. */
  remainingBudget(campaignId: string): number {
    const committed = [...this.deals.values()]
      .filter((d) => d.campaignId === campaignId && d.status !== 'cancelled')
      .reduce((sum, d) => sum + d.priceCents, 0);
    return this.campaign(campaignId).budgetCents - committed;
  }

  propose(campaignId: string, creatorId: string, priceCents: number): Deal {
    const campaign = this.campaign(campaignId);
    const creator = this.get(this.creators, creatorId, 'Creator');

    if (!rankCreators(campaign, [creator]).length) {
      throw new DomainError('not_eligible', `${creator.handle} does not fit this campaign's criteria.`);
    }
    if ([...this.deals.values()].some((d) => d.campaignId === campaignId && d.creatorId === creatorId && d.status !== 'cancelled')) {
      throw new DomainError('conflict', `${creator.handle} already has an open deal on this campaign.`);
    }
    if (priceCents > this.remainingBudget(campaignId)) {
      throw new DomainError('over_budget', `Only ${this.remainingBudget(campaignId)} cents left on this campaign.`);
    }

    const now = this.clock.now().toISOString();
    const deal: Deal = {
      id: `dl_${randomUUID().slice(0, 8)}`,
      campaignId,
      creatorId,
      priceCents,
      status: 'proposed',
      history: [{ status: 'proposed', at: now }],
    };
    this.deals.set(deal.id, deal);
    return deal;
  }

  accept(dealId: string): Deal {
    return this.move(dealId, 'accepted');
  }

  deliver(dealId: string, url: string): Deal {
    const deal = this.move(dealId, 'delivered');
    deal.deliverableUrl = url;
    return deal;
  }

  requestChanges(dealId: string): Deal {
    return this.move(dealId, 'funded');
  }

  approve(dealId: string): Deal {
    return this.move(dealId, 'approved');
  }

  /** Cancelling a funded deal gives the money back to the brand. */
  cancel(dealId: string): Deal {
    const before = this.deal(dealId).status;
    const deal = this.move(dealId, 'cancelled');
    if (before === 'funded') this.record(deal.id, 'refund', -deal.priceCents);
    return deal;
  }

  /**
   * Applies a verified payment-provider event. Idempotent: the same event id
   * applied twice changes nothing the second time.
   */
  applyPaymentEvent(event: { id: string; type: 'escrow.succeeded' | 'payout.succeeded'; dealId: string }): { applied: boolean; deal: Deal } {
    if (this.processedEvents.has(event.id)) {
      return { applied: false, deal: this.deal(event.dealId) };
    }

    let deal: Deal;
    if (event.type === 'escrow.succeeded') {
      deal = this.move(event.dealId, 'funded');
      this.record(deal.id, 'escrow_in', deal.priceCents);
    } else {
      deal = this.move(event.dealId, 'paid');
      const { creatorCents, feeCents } = split(deal.priceCents, this.feeBps);
      this.record(deal.id, 'creator_payout', -creatorCents);
      this.record(deal.id, 'platform_fee', -feeCents);
    }

    this.processedEvents.add(event.id);
    return { applied: true, deal };
  }

  entries(dealId?: string): LedgerEntry[] {
    return dealId ? this.ledger.filter((e) => e.dealId === dealId) : [...this.ledger];
  }

  /** Money held for a deal: must be 0 once it is paid or refunded. */
  balance(dealId: string): number {
    return this.entries(dealId).reduce((sum, e) => sum + e.amountCents, 0);
  }

  private move(dealId: string, to: Deal['status']): Deal {
    const next = transition(this.deal(dealId), to, this.clock.now());
    this.deals.set(dealId, next);
    return next;
  }

  private record(dealId: string, kind: LedgerEntry['kind'], amountCents: number): void {
    this.ledger.push({ dealId, kind, amountCents, at: this.clock.now().toISOString() });
  }

  private get<T>(map: Map<string, T>, id: string, label: string): T {
    const value = map.get(id);
    if (!value) throw new DomainError('not_found', `${label} ${id} not found.`);
    return value;
  }
}
