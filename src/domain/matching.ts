import type { Campaign, Creator } from './model.js';

export interface Match {
  creator: Creator;
  score: number; // 0..100
  reasons: string[];
}

/**
 * Ranks creators for a campaign. Deterministic and explainable on purpose:
 * a brand must be able to see *why* a creator is suggested, and the same
 * input must always give the same ranking (no LLM in the scoring path).
 */
export function rankCreators(campaign: Campaign, creators: Creator[], limit = 10): Match[] {
  const matches: Match[] = [];

  for (const c of creators) {
    // Hard filters first: a creator who fails one of these is never shown.
    if (!c.niches.includes(campaign.niche)) continue;
    if (!campaign.platforms.includes(c.platform)) continue;
    if (c.followers < campaign.minFollowers) continue;
    if (campaign.countries.length > 0 && !campaign.countries.includes(c.country)) continue;
    if (c.rateCents > campaign.budgetCents) continue;

    const reasons: string[] = [];

    // Engagement matters more than raw reach: 5% engagement is excellent.
    const engagement = Math.min(c.engagementRate / 0.05, 1);
    reasons.push(`${(c.engagementRate * 100).toFixed(1)}% engagement`);

    // Reach on a log scale, so 2M followers is not "20x better" than 100k.
    const reach = Math.min(Math.log10(Math.max(c.followers, 1)) / 7, 1);
    reasons.push(`${formatCount(c.followers)} followers on ${c.platform}`);

    // Value: cheaper per follower is better, compared to the campaign budget.
    const value = 1 - c.rateCents / campaign.budgetCents;
    reasons.push(`uses ${Math.round((c.rateCents / campaign.budgetCents) * 100)}% of the budget`);

    // Specialists beat generalists for the same niche.
    const focus = 1 / c.niches.length;
    if (c.niches.length === 1) reasons.push(`${campaign.niche} specialist`);

    const score = Math.round(100 * (0.45 * engagement + 0.25 * reach + 0.2 * value + 0.1 * focus));
    matches.push({ creator: c, score, reasons });
  }

  return matches.sort((a, b) => b.score - a.score || a.creator.handle.localeCompare(b.creator.handle)).slice(0, limit);
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}
