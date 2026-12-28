// npm run demo: one campaign from brief to payout, in the terminal.
import { Marketplace } from '../src/app/marketplace.js';
import { seed } from '../src/seed.js';

const eur = (c: number) => `${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} EUR`;
const m = new Marketplace(1000);
const campaign = seed(m);

console.log(`\nCampaign  ${campaign.brand} - "${campaign.title}"   budget ${eur(campaign.budgetCents)}\n`);
console.log('Best creators (hard filters: niche, platform, followers, country, budget)');
for (const [i, match] of m.matches(campaign.id, 4).entries()) {
  console.log(`  ${i + 1}. ${match.creator.handle.padEnd(16)} score ${String(match.score).padStart(3)}   ${match.reasons.slice(0, 2).join(', ')}`);
}

const pick = m.matches(campaign.id)[0]!.creator;
const deal = m.propose(campaign.id, pick.id, pick.rateCents);
const step = (label: string) => console.log(`  ${label.padEnd(44)} -> ${m.deal(deal.id).status}`);

console.log(`\nDeal with ${pick.handle} for ${eur(deal.priceCents)}`);
step('brand proposes');
m.accept(deal.id); step('creator accepts');
m.applyPaymentEvent({ id: 'evt_1', type: 'escrow.succeeded', dealId: deal.id }); step('payment webhook: escrow received');
m.applyPaymentEvent({ id: 'evt_1', type: 'escrow.succeeded', dealId: deal.id }); step('same webhook sent twice (ignored)');
m.deliver(deal.id, 'https://youtu.be/demo'); step('creator delivers the video');
m.approve(deal.id); step('brand approves');
m.applyPaymentEvent({ id: 'evt_2', type: 'payout.succeeded', dealId: deal.id }); step('payment webhook: payout sent');

console.log('\nLedger');
for (const e of m.entries(deal.id)) console.log(`  ${e.kind.padEnd(16)} ${eur(e.amountCents).padStart(14)}`);
console.log(`  ${'balance held'.padEnd(16)} ${eur(m.balance(deal.id)).padStart(14)}`);
console.log(`\nBudget left for other creators: ${eur(m.remainingBudget(campaign.id))}\n`);
