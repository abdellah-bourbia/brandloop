// Domain types. Money is always an integer number of cents.

export type Niche = 'gaming' | 'anime' | 'beauty' | 'fitness' | 'tech' | 'food' | 'travel';
export type Platform = 'youtube' | 'tiktok' | 'instagram';

export interface Creator {
  id: string;
  handle: string;
  niches: Niche[];
  platform: Platform;
  followers: number;
  /** Average interactions / views on recent posts, 0..1 */
  engagementRate: number;
  /** What the creator charges for one deliverable, in cents */
  rateCents: number;
  country: string;
}

export interface Campaign {
  id: string;
  brand: string;
  title: string;
  brief: string;
  niche: Niche;
  platforms: Platform[];
  minFollowers: number;
  budgetCents: number;
  countries: string[];
}

export type DealStatus = 'proposed' | 'accepted' | 'funded' | 'delivered' | 'approved' | 'paid' | 'cancelled';

export interface Deal {
  id: string;
  campaignId: string;
  creatorId: string;
  priceCents: number;
  status: DealStatus;
  deliverableUrl?: string;
  history: { status: DealStatus; at: string }[];
}

export interface LedgerEntry {
  dealId: string;
  kind: 'escrow_in' | 'creator_payout' | 'platform_fee' | 'refund';
  amountCents: number;
  at: string;
}

export class DomainError extends Error {
  constructor(
    public readonly code: 'not_found' | 'invalid_transition' | 'over_budget' | 'conflict' | 'not_eligible',
    message: string,
  ) {
    super(message);
  }
}
