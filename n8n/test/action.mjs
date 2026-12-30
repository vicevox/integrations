// Runs the operations of the action node in a running n8n against the ViceVox Sandbox.
// Usage: action.mjs URL, with VICEVOX_API_KEY: a key of a workspace that has a sandbox account, and
// VICEVOX_WORKSPACE and VICEVOX_HANDLE to choose them. An account takes 60 writes an hour, and a run makes about 30.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { connect } from './n8n.mjs';

const url = process.argv[2];
const apiKey = process.env.VICEVOX_API_KEY;
const handle = process.env.VICEVOX_HANDLE ?? 'demo';
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const n8n = await connect(url);
const type = 'viceVoxApi';
const credential = await n8n.credential(type, { apiKey });
const credentials = { [type]: { id: credential.id, name: 'ViceVox' } };
assert.equal((await n8n.testCredential(credential.id, type, { apiKey })).status, 'OK');
assert.equal((await n8n.testCredential(credential.id, type, { apiKey: 'btk1_no' })).status, 'Error');

const nodeType = { name: 'n8n-nodes-vicevox.viceVox', version: 1 };
async function options(methodName, currentNodeParameters) {
	const body = { path: 'x', nodeTypeAndVersion: nodeType, methodName, currentNodeParameters, credentials };
	return await n8n.call('POST', '/dynamic-node-parameters/options', body);
}
const spaces = await options('getWorkspaces', {});
const { value: workspaceId } = spaces.find((o) => o.name === (process.env.VICEVOX_WORKSPACE ?? o.name));
const accountId = (await options('getAccounts', { workspaceId })).find((o) => o.name === `${handle} (sandbox)`)?.value;
assert.ok(accountId, `the workspace has no sandbox account ${handle}`);
assert.ok((await options('getAccounts', {})).some((o) => o.value === accountId));
console.log('ok: credential and lists');

/** Runs the node once for each item, and answers with its output items. */
async function run(resource, operation, parameters, { items = [{}], node = {}, binary = false } = {}) {
	const path = randomUUID();
	await n8n.activate([
		{ name: 'Webhook', type: 'n8n-nodes-base.webhook', typeVersion: 2, webhookId: path, parameters: { path, httpMethod: 'POST', responseMode: 'lastNode', responseData: 'allEntries' } },
		{ name: 'Split', type: 'n8n-nodes-base.splitOut', typeVersion: 1, parameters: { fieldToSplitOut: 'body.items', options: {} } },
		...(binary ? [{ name: 'File', type: 'n8n-nodes-base.convertToFile', typeVersion: 1.1, parameters: { operation: 'toBinary', sourceProperty: 'file', options: { fileName: 'pixel.png', mimeType: 'image/png' } } }] : []),
		{ name: 'ViceVox', type: nodeType.name, typeVersion: 1, credentials, parameters: { resource, operation, ...parameters }, ...node },
	]);
	const call = () =>
		fetch(`${url}/webhook/${path}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ items }),
		});
	let response = await call();
	// n8n 2 answers the activation before it registers the webhook.
	for (let tries = 0; response.status === 404 && tries < 40; tries++) {
		await new Promise((resolve) => setTimeout(resolve, 250));
		response = await call();
	}
	const output = await response.json();
	if (!response.ok) {
		const { results } = await n8n.call('GET', '/executions');
		const { data } = await n8n.call('GET', `/executions/${results[0].id}`);
		assert.fail(`${resource} ${operation}: ${JSON.stringify(output)} ${data.slice(-3000)}`);
	}
	console.log(`ok: ${resource} ${operation}`);
	return output;
}

const on = { accountId };
const id = randomUUID().slice(0, 8);

const accounts = await run('account', 'getAll', { workspaceId });
assert.ok(accounts.some((account) => account.id === accountId));
assert.equal((await run('account', 'get', on))[0].platform, 'sandbox');

const texts = [{ text: `One ${id}` }, { text: `Two ${id}` }];
const posts = await run('post', 'create', { ...on, text: '={{ $json.text }}' }, { items: texts });
assert.equal(posts.length, 2);
assert.ok(posts.every((post) => post.status === 'succeeded' && post.url.startsWith('https://vicevox.com/sandbox/')));

const key = randomUUID();
const once = { ...on, text: `Once ${id}`, options: { idempotencyKey: key } };
const [first] = await run('post', 'create', once);
const [again] = await run('post', 'create', once);
assert.equal(again.action_id, first.action_id);

const [threaded] = await run('post', 'create', { ...on, text: `Thread ${id}`, postFields: { thread: ['second', ''], title: '' } });
assert.equal(threaded.status, 'succeeded');

const [seen] = await run('post', 'get', { ...on, target: first.url });
assert.equal(seen.text, `Once ${id}`);
assert.equal((await run('post', 'getFeed', { ...on, feed: 'for_you', limit: 5 })).length, 5);
const [sample] = await run('post', 'search', { ...on, query: 'coffee', limit: 2 });
assert.match(sample.author_handle, /sample/);
const person = `@${sample.author_handle}`;
for (const operation of ['like', 'bookmark', 'repost']) {
	assert.equal((await run('post', operation, { ...on, target: sample.url }))[0].status, 'succeeded');
}
const [reply] = await run('post', 'reply', { ...on, target: sample.url, text: `Reply ${id}` });
assert.ok(reply.url);
await run('post', 'quote', { ...on, target: sample.url, text: `Quote ${id}` });
await run('post', 'delete', { ...on, target: posts[1].url });

const file = { items: [{ file: PIXEL }], binary: true };
const [uploaded] = await run('post', 'create', { ...on, text: `Binary ${id}`, mediaFrom: 'binary', mediaBinary: 'data' }, file);
assert.equal(uploaded.status, 'succeeded');
const [media] = await run('media', 'upload', { workspaceId, binaryField: 'data', altText: 'A pixel' }, file);
await run('post', 'create', { ...on, text: `Media ID ${id}`, mediaFrom: 'id', mediaIds: media.id });
const logo = 'https://vicevox.com/icons/icon-512.png';
assert.ok((await run('media', 'import', { workspaceId, url: logo }))[0].id);
await run('post', 'create', { ...on, text: `URL ${id}`, mediaFrom: 'url', mediaUrls: logo });

const conversations = await run('message', 'getConversations', { ...on, limit: 5 });
assert.ok(conversations.length > 0);
assert.equal((await run('message', 'send', { ...on, to: person, text: `Hello ${id}` }))[0].status, 'succeeded');
const messages = await run('message', 'getConversation', { ...on, conversation: person, limit: 5 });
assert.ok(messages.some((message) => message.text === `Hello ${id}`));

assert.ok((await run('notification', 'getAll', { ...on, limit: 3 })).length > 0);
assert.equal((await run('person', 'getProfile', on))[0].handle, handle);
await run('person', 'follow', { ...on, user: person });
assert.ok((await run('person', 'getFollowing', { ...on, limit: 20 })).some((p) => p.handle === sample.author_handle));
await run('person', 'unfollow', { ...on, user: person });
await run('person', 'getFollowers', { ...on, limit: 5 });

const [profile] = await run('action', 'run', { ...on, actionType: 'update_profile', parameters: '{"bio":"Test account"}' });
assert.equal(profile.status, 'succeeded');
const soon = new Date(Date.now() + 3600_000).toISOString();
const [later] = await run('post', 'create', { ...on, text: `Later ${id}`, options: { runAt: soon } });
assert.equal(later.status, 'scheduled');
assert.equal((await run('action', 'get', { actionId: later.action_id }))[0].status, 'scheduled');

// A refusal has the API's own words, and an item that fails does not stop the others.
const go = { node: { onError: 'continueRegularOutput' } };
const [refused] = await run('post', 'create', { ...on, text: '' }, go);
assert.match(refused.error, /needs `text`/);
const [missing] = await run('post', 'reply', { ...on, target: 'https://example.com/none', text: 'x' }, go);
assert.match(missing.error, /no such post/);
const [broken] = await run('action', 'run', { ...on, actionType: 'update_profile', parameters: '[1]' }, go);
assert.match(broken.error, /JSON object/);
console.log('ok: action node');
