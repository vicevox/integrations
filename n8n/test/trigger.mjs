// Runs the trigger node in a running n8n: it must make its webhook and its alert in ViceVox, start
// the workflow for a real delivery, and remove both again.
// Usage: trigger.mjs URL, with VICEVOX_API_KEY (not limited to workspaces), VICEVOX_HANDLE and an n8n whose WEBHOOK_URL is public over https.

import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';

import { connect } from './n8n.mjs';

const url = process.argv[2];
const apiKey = process.env.VICEVOX_API_KEY;
const base = process.env.VICEVOX_API ?? 'https://api.vicevox.com';

async function api(method, path, body) {
	const headers = { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' };
	const response = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
	const text = await response.text();
	assert.ok(response.ok, `${method} ${path}: ${response.status} ${text}`);
	return text ? JSON.parse(text) : null;
}
const spaces = await api('GET', '/v1/agency/workspaces');
const { id: workspaceId } = spaces.find(({ name }) => name === (process.env.VICEVOX_WORKSPACE ?? name));
const { accounts } = await api('GET', `/v1/workspaces/${workspaceId}/accounts`);
const account = accounts.find((a) => a.platform === 'sandbox' && a.handle === (process.env.VICEVOX_HANDLE ?? 'demo'));
const webhooks = async () => (await api('GET', `/v1/webhooks?workspace_id=${workspaceId}`)).items;
const alerts = async () => (await api('GET', `/v1/workspaces/${workspaceId}/alerts`)).alerts;

const n8n = await connect(url);
const type = 'viceVoxApi';
const credential = await n8n.credential(type, { apiKey });
const trigger = (parameters) => ({
	name: 'ViceVox Trigger',
	type: 'n8n-nodes-vicevox.viceVoxTrigger',
	typeVersion: 1,
	webhookId: randomUUID(),
	parameters: { workspaceId, ...parameters },
	credentials: { [type]: { id: credential.id, name: 'ViceVox' } },
});
const next = { name: 'Next', type: 'n8n-nodes-base.noOp', typeVersion: 1 };
const deactivate = async ({ id }) => {
	const { versionId } = await n8n.call('GET', `/workflows/${id}`);
	(await n8n.call('POST', `/workflows/${id}/deactivate`, { versionId }, { allowFailure: true })) ??
		(await n8n.call('PATCH', `/workflows/${id}`, { active: false, versionId }));
};
const runs = async ({ id }) => {
	const filter = encodeURIComponent(JSON.stringify({ workflowId: id }));
	const { results } = await n8n.call('GET', `/executions?filter=${filter}`);
	return await Promise.all(results.map((r) => n8n.call('GET', `/executions/${r.id}`)));
};
async function until(what, check, seconds = 40) {
	for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
		// A long wait survives a connection that breaks.
		const found = await check().catch((error) => {
			if (error.message !== 'fetch failed') throw error;
		});
		if (found) return found;
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
	assert.fail(`no ${what} after ${seconds} seconds`);
}

const before = { webhooks: (await webhooks()).length, alerts: (await alerts()).length };

const finished = await n8n.activate([trigger({ event: 'action.finished' }), next]);
const made = await until('webhook', async () => (await webhooks()).length > before.webhooks && (await webhooks())[0]);
assert.deepEqual(made.event_types, ['action.finished']);
console.log('ok: the trigger makes its webhook');
const text = `Trigger ${randomUUID().slice(0, 8)}`;
const action = await api('POST', `/v1/accounts/${account.id}/actions`, { type: 'post', text, wait: 30 });
const [run] = await until('execution', async () => {
	const found = await runs(finished);
	return found.length > 0 && found;
});
assert.equal(run.status, 'success');
assert.ok(run.data.includes(action.id));
console.log('ok: a delivery starts the workflow');

// A delivery without a valid signature starts nothing.
const forged = JSON.stringify({ id: randomUUID(), type: 'action.finished', createdAt: new Date().toISOString(), data: {} });
const t = Math.floor(Date.now() / 1000);
const v1 = createHmac('sha256', 'whsec_wrong').update(`${t}.${forged}`).digest('hex');
const answer = await fetch(made.url, {
	method: 'POST',
	headers: { 'content-type': 'application/json', 'x-vicevox-signature': `t=${t},v1=${v1}` },
	body: forged,
});
assert.equal(answer.status, 401);
assert.equal((await runs(finished)).length, 1);
console.log('ok: a forged delivery is refused');
await deactivate(finished);
await until('removal', async () => (await webhooks()).length === before.webhooks);
console.log('ok: the trigger removes its webhook');

const social = await n8n.activate([
	trigger({ event: 'alert.triggered', accountIds: [account.id], kinds: ['reply', 'mention', 'message'], options: { interval: 10, exclude: 'giveaway' } }),
	next,
]);
const alert = await until('alert', async () => (await alerts()).length > before.alerts && (await alerts())[0]);
assert.equal(alert.webhook, true);
assert.equal(alert.interval_minutes, 10);
assert.deepEqual(alert.match.exclude, ['giveaway']);
if (process.env.WAIT_FOR_EVENT) {
	const [event] = await until('social event', async () => {
		const found = await runs(social);
		return found.length > 0 && found;
	}, 600);
	assert.ok(/"(reply|mention|message)"/.test(event.data));
	console.log('ok: a social event starts the workflow');
}
await deactivate(social);
await until('removal', async () => (await webhooks()).length === before.webhooks && (await alerts()).length === before.alerts);
console.log('ok: the trigger removes its alert');
