import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';

import { isSignatureValid } from '../nodes/ViceVoxTrigger/signature.ts';

const SECRET = 'whsec_test';
const NOW = 1_800_000_000_000;
const body = Buffer.from('{"id":"1"}');
const sign = (time: number, secret = SECRET, of = body) =>
	`t=${time},v1=${createHmac('sha256', secret).update(`${time}.`).update(of).digest('hex')}`;
const seconds = NOW / 1000;

test('accepts the signature of the body', () => {
	assert.equal(isSignatureValid(body, sign(seconds), SECRET, NOW), true);
	assert.equal(isSignatureValid(body, sign(seconds - 299), SECRET, NOW), true);
});

test('refuses another secret, another body, an old time and a broken header', () => {
	assert.equal(isSignatureValid(body, sign(seconds, 'whsec_other'), SECRET, NOW), false);
	assert.equal(isSignatureValid(Buffer.from('{}'), sign(seconds), SECRET, NOW), false);
	assert.equal(isSignatureValid(body, sign(seconds - 301), SECRET, NOW), false);
	for (const header of [undefined, '', 't=1', 'v1=00', `t=${seconds},v1=zz`]) {
		assert.equal(isSignatureValid(body, header, SECRET, NOW), false);
	}
});

test('refuses everything when the trigger has no secret', () => {
	assert.equal(isSignatureValid(body, sign(seconds, ''), '', NOW), false);
});
