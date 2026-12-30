import { createHmac, timingSafeEqual } from 'crypto';

const TOLERANCE_SECONDS = 300;

/** Checks the `X-ViceVox-Signature` header (`t=<unix seconds>,v1=<hex>`) against the raw body. */
export function isSignatureValid(
	rawBody: Buffer,
	header: string | undefined,
	secret: string,
	now: number = Date.now(),
): boolean {
	if (!header || !secret) return false;
	const parts = header.split(',').map((part) => part.trim());
	const time = parts.find((part) => part.startsWith('t='))?.slice(2) ?? '';
	if (!/^\d{1,12}$/.test(time)) return false;
	if (Math.abs(now / 1000 - Number(time)) > TOLERANCE_SECONDS) return false;

	const expected = createHmac('sha256', secret).update(`${time}.`).update(rawBody).digest();
	return parts.some((part) => {
		if (!/^v1=[\da-f]{64}$/i.test(part)) return false;
		return timingSafeEqual(Buffer.from(part.slice(3), 'hex'), expected);
	});
}
