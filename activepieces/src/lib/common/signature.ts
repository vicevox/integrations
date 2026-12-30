import { createHmac, timingSafeEqual } from 'node:crypto';

const TOLERANCE_SECONDS = 300;

/** Checks the `X-ViceVox-Signature` header (`t=<unix seconds>,v1=<hex>`) against the raw body. */
export function isSignatureValid(rawBody: string, header: string | undefined, secret: string, now = Date.now()): boolean {
  const parts = (header ?? '').split(',').map((part) => part.trim());
  const time = parts.find((part) => part.startsWith('t='))?.slice(2) ?? '';
  if (!secret || !/^\d{1,12}$/.test(time) || Math.abs(now / 1000 - Number(time)) > TOLERANCE_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${time}.${rawBody}`).digest();
  return parts.some((part) => /^v1=[\da-f]{64}$/i.test(part) && timingSafeEqual(Buffer.from(part.slice(3), 'hex'), expected));
}
