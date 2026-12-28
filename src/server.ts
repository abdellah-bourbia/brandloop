import { Marketplace } from './app/marketplace.js';
import { buildApp } from './http/app.js';
import { seed } from './seed.js';

const secret = process.env.WEBHOOK_SECRET;
if (!secret || secret.length < 16) {
  console.error('Set WEBHOOK_SECRET (16+ characters) before starting the server.');
  process.exit(1);
}

const marketplace = new Marketplace(Number(process.env.PLATFORM_FEE_BPS ?? 1000));
seed(marketplace);

const app = buildApp({ marketplace, webhookSecret: secret });
const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: '0.0.0.0' });
console.log(`brandloop listening on http://localhost:${port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close(); // finish in-flight requests
    process.exit(0);
  });
}
