import { DomainError, type Deal, type DealStatus } from './model.js';

/**
 * The deal lifecycle as an explicit state machine. Any transition not listed
 * here is refused, so a deal can never be paid before the brand approved it,
 * or approved before anything was delivered.
 */
const transitions: Record<DealStatus, DealStatus[]> = {
  proposed: ['accepted', 'cancelled'],
  accepted: ['funded', 'cancelled'],
  funded: ['delivered', 'cancelled'], // cancelling a funded deal triggers a refund
  delivered: ['approved', 'funded'], // brand can ask for changes: back to funded
  approved: ['paid'],
  paid: [],
  cancelled: [],
};

export function canTransition(from: DealStatus, to: DealStatus): boolean {
  return transitions[from].includes(to);
}

export function transition(deal: Deal, to: DealStatus, now: Date): Deal {
  if (!canTransition(deal.status, to)) {
    throw new DomainError('invalid_transition', `A ${deal.status} deal cannot become ${to}.`);
  }
  return { ...deal, status: to, history: [...deal.history, { status: to, at: now.toISOString() }] };
}

export const allowedNext = (status: DealStatus): readonly DealStatus[] => transitions[status];
