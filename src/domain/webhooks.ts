import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Payment-provider webhooks signed like Stripe's: header `t=<unix>,v1=<hex hmac>`,
 * HMAC-SHA256 of `${t}.${rawBody}`. Checked in constant time, with a replay window.
 */
export function sign(rawBody: string, secret: string, unixTime: number): string {
  const mac = createHmac('sha256', secret).update(`${unixTime}.${rawBody}`).digest('hex');
  return `t=${unixTime},v1=${mac}`;
}

export type SignatureCheck = { ok: true } | { ok: false; reason: string };

export function verify(rawBody: string, header: string | undefined, secret: string, nowUnix: number, toleranceSec = 300): SignatureCheck {
  if (!header) return { ok: false, reason: 'missing signature header' };

  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=', 2) as [string, string]));
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(t) || !v1) return { ok: false, reason: 'malformed signature header' };
  if (Math.abs(nowUnix - t) > toleranceSec) return { ok: false, reason: 'timestamp outside tolerance (replay?)' };

  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  const given = Buffer.from(v1, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: 'signature mismatch' };
  }
  return { ok: true };
}
