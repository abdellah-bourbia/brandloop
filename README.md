# brandloop

[![CI](https://github.com/abdellah-bourbia/brandloop/actions/workflows/ci.yml/badge.svg)](https://github.com/abdellah-bourbia/brandloop/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20%20%7C%2022-339933?logo=nodedotjs&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify)
![license](https://img.shields.io/badge/license-MIT-blue)

**The back end of a brand × creator marketplace: find the right creators for a campaign, run the deal, hold the money, pay the creator and keep the platform fee. TypeScript, Node.js, Fastify.**

<img src="docs/demo.png" width="620" alt="npm run demo">

## In 30 seconds

- **The problem.** A brand has a budget and a brief; hundreds of creators could do the job. Someone has to pick them, agree on a price, make sure the brand pays *before* the work and the creator is paid *after* approval, and never lose a cent along the way.
- **What it does.** Ranks creators with an **explainable score** (engagement over raw reach), runs each deal through a **strict state machine**, holds the money in **escrow** with a ledger, splits the payout with a **platform fee**, and processes **signed, idempotent payment webhooks** (Stripe-style).
- **Why it matters.** I make content myself (540K+ followers across my channels): I've been on the creator side of these deals. This is the platform I would want to use.

## Try it (Node 20+)

```bash
git clone https://github.com/abdellah-bourbia/brandloop && cd brandloop
npm ci
npm run demo      # the whole flow in the terminal (screenshot above)
npm test          # 18 tests
WEBHOOK_SECRET=$(openssl rand -hex 24) npm start     # API on :3000
curl localhost:3000/health
```

## The deal lifecycle

```mermaid
stateDiagram-v2
    [*] --> proposed: brand proposes a price
    proposed --> accepted: creator accepts
    accepted --> funded: webhook escrow.succeeded
    funded --> delivered: creator submits the video
    delivered --> funded: brand asks for changes
    delivered --> approved: brand approves
    approved --> paid: webhook payout.succeeded
    proposed --> cancelled
    accepted --> cancelled
    funded --> cancelled: refund to the brand
    paid --> [*]
    cancelled --> [*]
```

Any other move is refused with `409`: a deal can't be paid before it is approved, or approved before something was delivered.

## How money is handled

```mermaid
flowchart LR
    B[Brand] -->|"escrow_in +450.00"| E[(Escrow ledger<br/>per deal)]
    E -->|"creator_payout -405.00"| C[Creator]
    E -->|"platform_fee -45.00"| P[Platform 10%]
    E -.->|"refund if cancelled"| B
```

- **Integer cents everywhere.** No floats, no rounding drift.
- **The split always adds up**: fee rounded down, creator gets the rest. Tested on many amounts.
- **Balance per deal must end at 0** once paid or refunded. The tests check it.
- **The campaign budget can't be overspent**: a new deal is refused if it exceeds what's left.

## Payment webhooks

```http
POST /webhooks/payments
x-signature: t=1767600000,v1=5f2b...   (HMAC-SHA256 of "t.body")
{ "id": "evt_123", "type": "escrow.succeeded", "dealId": "dl_ab12cd34" }
```

1. The signature is checked on the **raw bytes** of the body, in constant time, with a 5-minute **replay window**.
2. The event id is remembered: providers retry, and the **same event applied twice changes nothing**.
3. Only then does the deal move forward.

## Matching

Hard filters first (niche, platform, minimum followers, country, rate within budget), then a score out of 100:

| Weight | Signal | Why |
|---|---|---|
| 45% | engagement rate (5% = max) | an engaged 80k audience sells more than a passive 1M |
| 25% | reach, on a log scale | 2M followers is not "20× better" than 100k |
| 20% | price vs budget | leaves budget for more creators |
| 10% | niche focus | specialists beat generalists |

Every match comes with its **reasons** in plain words, so a brand sees *why* a creator is suggested. The scoring is deterministic on purpose: same input, same ranking.

## API

| Method | Route | Notes |
|---|---|---|
| `POST` | `/creators`, `/campaigns` | validated with Zod, 400 with errors per field |
| `GET` | `/campaigns/:id/matches?limit=` | ranked creators with reasons, budget left |
| `POST` | `/deals` | 422 if not eligible or over budget, 409 if already open |
| `POST` | `/deals/:id/accept` · `/deliver` · `/request-changes` · `/approve` · `/cancel` | state machine, 409 on an invalid move |
| `GET` | `/deals/:id` | deal, history and ledger |
| `POST` | `/webhooks/payments` | signed, idempotent |

## Project layout

```
src/domain     pure business rules: matching, state machine, payout split, signatures
src/app        Marketplace service: budget, escrow ledger, idempotency
src/http       Fastify routes, Zod validation, one error format
scripts/demo   the terminal demo
test/          unit tests on the rules + HTTP tests with fastify.inject
```

Storage is in memory behind the `Marketplace` service; a Postgres version would keep the same service and tests.

## How this was built

Designed and reviewed by me, written with AI assistance (Claude Code) as a pair programmer. The tests and the CI are the proof that it works.

## License

MIT
