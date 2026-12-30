// Tests the package that npm gets: dist/index.js, with the API replaced by nock.

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { afterEach, test } from 'node:test';

import nock from 'nock';

const { vicevox } = createRequire(import.meta.url)('../dist/index.js');
const actions = vicevox.actions();
const { new_social_event: trigger } = vicevox.triggers();

const auth = { type: 'SECRET_TEXT', secret_text: ' btk1_test ' };
const api = () => nock('https://api.vicevox.com', { reqheaders: { authorization: 'Bearer btk1_test' } });
// Activepieces puts the connection in the values of the fields too.
const run = (name, propsValue = {}) => actions[name].run({ auth, propsValue: { auth, account_id: 'a', ...propsValue } });

function memory() {
  const data = new Map();
  return {
    data,
    get: async (key) => data.get(key) ?? null,
    put: async (key, value) => (data.set(key, value), value),
    delete: async (key) => void data.delete(key),
  };
}
const done = (result, more) => ({ id: 'x', type: 'post', status: 'succeeded', result, error: null, challenge: null, ...more });

nock.disableNetConnect();
afterEach(() => {
  assert.deepEqual(nock.pendingMocks(), []);
  nock.cleanAll();
});

test('the key is checked against /v1/me', async () => {
  const { validate } = vicevox.auth;
  api().get('/v1/me').reply(200, { user: {} });
  assert.deepEqual(await validate({ auth: ' btk1_test ' }), { valid: true });
  api().get('/v1/me').reply(401, { title: 'x' });
  assert.match((await validate({ auth: ' btk1_test ' })).error, /key is not valid/);
});

test('a post sends the filled fields and the key, and imports the media', async () => {
  api().get('/v1/accounts/a').reply(200, { workspace_id: 'w' });
  api().post('/v1/workspaces/w/media-imports', { source_url: 'https://e.com/a.png' }).reply(202, { id: 'i', status: 'succeeded', media_asset_id: 'm' });
  api().get('/v1/workspaces/w/media/m').reply(200, { status: 'ready' });
  api()
    .post('/v1/accounts/a/actions', { type: 'post', text: 'Hello', media: ['m'], wait: 45 })
    .matchHeader('idempotency-key', 'row-1')
    .reply(200, done({ type: 'created', url: 'https://x.com/1', id: '1' }));
  const input = { text: 'Hello', title: '', thread: [], link: undefined, media_urls: [' https://e.com/a.png ', ''], unique_key: 'row-1' };
  assert.deepEqual(await run('create_post', input), { action_id: 'x', status: 'succeeded', url: 'https://x.com/1' });
});

test('a later post has no wait', async () => {
  api()
    .post('/v1/accounts/a/actions', { type: 'post', text: 'Hello', run_at: '2027-01-15T09:00:00.000Z' })
    .reply(202, done(null, { status: 'scheduled' }));
  const later = await run('create_post', { text: 'Hello', run_at: '2027-01-15T09:00:00Z' });
  assert.deepEqual(later, { action_id: 'x', status: 'scheduled', url: null });
});

test('an action that needs more time is read again', async () => {
  api().post('/v1/accounts/a/actions').reply(202, done(null, { status: 'running' }));
  api().get('/v1/actions/x').query({ wait: '45' }).reply(200, done({ url: 'u' }));
  assert.equal((await run('reply', { target: 't', text: 'b' })).url, 'u');
});

test('a refusal and a failed action have the words of the API', async () => {
  api().post('/v1/accounts/a/actions').reply(429, { code: 'account_limit', detail: 'The account may make 60 writes in any hour.' });
  await assert.rejects(run('send_message', { to: 'a', text: 'b' }), /^Error: The account may make 60 writes in any hour\.$/);
  api().post('/v1/accounts/a/actions').reply(502, '<html>');
  await assert.rejects(run('send_message', { to: 'a', text: 'b' }), /status 502/);
  api().post('/v1/accounts/a/actions').reply(200, done(null, { status: 'failed', error: { code: 'not_found', message: 'no such post' } }));
  await assert.rejects(run('reply', { target: 't', text: 'b' }), /no such post \(not_found\)/);
});

test('any action gives its whole result', async () => {
  api()
    .post('/v1/accounts/a/actions', { type: 'search', kind: 'posts', query: 'shoes', wait: 45 })
    .reply(200, done({ type: 'posts', items: [{ id: 'p' }] }));
  const found = await run('run_action', { type: ' search ', parameters: { kind: 'posts', query: 'shoes' } });
  assert.deepEqual(found.result.items, [{ id: 'p' }]);
});

test('a dropdown lists the accounts of all workspaces, or says why it is empty', async () => {
  const { options } = actions.create_post.props.account_id;
  assert.equal((await options({}, {})).disabled, true);
  api().get('/v1/agency/workspaces').reply(200, [{ id: 'w', name: 'Acme' }]);
  api().get('/v1/workspaces/w/accounts').reply(200, { accounts: [{ id: 'a', handle: 'acme', label: 'Main', platform: 'x' }] });
  assert.deepEqual((await options({ auth }, {})).options, [{ value: 'a', label: 'acme (x)' }]);
  api().get('/v1/agency/workspaces').reply(403, { detail: 'You do not have permission.' });
  assert.equal((await options({ auth }, {})).placeholder, 'You do not have permission.');
});

const props = { workspace_id: 'w', account_ids: ['a'], kinds: ['reply'], interval: 30 };
const uuid = (value) => /^[\da-f-]{36}$/.test(value);
const createWebhook = () =>
  api()
    .post('/v1/webhooks', { name: 'Activepieces', url: 'https://ap/h', event_types: ['alert.triggered'], active: true, workspace_id: 'w' })
    .matchHeader('idempotency-key', uuid)
    .reply(201, { webhook: { id: 'h' }, signing_secret: 's' });
function removeAll(alerts) {
  api().get('/v1/workspaces/w/alerts').reply(200, { alerts });
  api().get('/v1/webhooks').query({ workspace_id: 'w' }).reply(200, { items: [{ id: 'h', updated_at: 'T' }] });
  api().delete('/v1/webhooks/h').query({ expected_updated_at: 'T' }).matchHeader('idempotency-key', uuid).reply(200, {});
}

test('the trigger makes its webhook and alert, starts once for each event, and removes both', async () => {
  const store = memory();
  const context = { auth, propsValue: props, store, webhookUrl: 'https://ap/h' };
  createWebhook();
  api()
    .post('/v1/workspaces/w/alerts', { account_ids: ['a'], events: ['reply'], interval_minutes: 30, webhook: true })
    .reply(201, { id: 'l' });
  await trigger.onEnable(context);

  const deliver = (event, secret = 's') => {
    const rawBody = JSON.stringify(event);
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
    return trigger.run({ ...context, payload: { rawBody, body: event, headers: { 'x-vicevox-signature': `t=${t},v1=${v1}` } } });
  };
  const event = { id: 'e', type: 'alert.triggered', createdAt: 'T', data: { alert_id: 'l', kind: 'reply', text: 'Hi' } };
  assert.deepEqual(await deliver(event, 'wrong'), []);
  assert.deepEqual(await deliver(event), [{ alert_id: 'l', kind: 'reply', text: 'Hi', event_id: 'e' }]);
  assert.deepEqual(await deliver(event), []);
  assert.deepEqual(await deliver({ ...event, id: 'f', data: { alert_id: 'other' } }), []);
  assert.deepEqual(await deliver({ ...event, id: 'g', type: 'webhook.test' }), []);

  removeAll([{ id: 'l' }]);
  api().delete('/v1/alerts/l').reply(204);
  await trigger.onDisable(context);
  assert.equal(store.data.size, 0);
});

test('a refused alert leaves no webhook behind', async () => {
  createWebhook();
  api().post('/v1/workspaces/w/alerts').reply(422, { detail: 'The account does not offer this event.' });
  removeAll([]);
  await assert.rejects(trigger.onEnable({ auth, propsValue: props, store: memory(), webhookUrl: 'https://ap/h' }), /does not offer/);
});
