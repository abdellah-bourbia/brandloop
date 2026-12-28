import type { Marketplace } from './app/marketplace.js';
import type { Campaign } from './domain/model.js';

/** Fictional creators and one campaign, so the API is usable right after start. */
export function seed(m: Marketplace): Campaign {
  const creators = [
    { handle: '@pixelsensei', niches: ['anime'], platform: 'youtube', followers: 540_000, engagementRate: 0.061, rateCents: 180_000, country: 'FR' },
    { handle: '@otaku.kitchen', niches: ['anime', 'food'], platform: 'tiktok', followers: 1_200_000, engagementRate: 0.034, rateCents: 220_000, country: 'FR' },
    { handle: '@shonen.daily', niches: ['anime'], platform: 'tiktok', followers: 85_000, engagementRate: 0.092, rateCents: 45_000, country: 'BE' },
    { handle: '@gamerlena', niches: ['gaming', 'anime', 'tech'], platform: 'youtube', followers: 2_300_000, engagementRate: 0.018, rateCents: 450_000, country: 'FR' },
    { handle: '@mangamood', niches: ['anime'], platform: 'instagram', followers: 310_000, engagementRate: 0.027, rateCents: 90_000, country: 'FR' },
    { handle: '@fitwithnoa', niches: ['fitness'], platform: 'tiktok', followers: 640_000, engagementRate: 0.05, rateCents: 120_000, country: 'FR' },
  ] as const;
  for (const c of creators) m.addCreator({ ...c, niches: [...c.niches] });

  return m.addCampaign({
    brand: 'Hoshi Ramen',
    title: 'Anime night launch',
    brief: 'Launch of a ramen box inspired by anime classics. One short video per creator.',
    niche: 'anime',
    platforms: ['tiktok', 'youtube'],
    minFollowers: 50_000,
    budgetCents: 400_000,
    countries: ['FR', 'BE'],
  });
}
