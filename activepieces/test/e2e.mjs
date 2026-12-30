// Installs a package in a running Activepieces and lets flows use the trigger and the actions against
// the ViceVox Sandbox. Usage: e2e.mjs URL ARCHIVE (see run.sh for the environment).

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [url, archive] = process.argv.slice(2);
const { VICEVOX_API_KEY: apiKey, VICEVOX_WORKSPACE: workspaceName, VICEVOX_HANDLE: handle } = process.env;
const vicevoxUrl = process.env.VICEVOX_API ?? 'https://api.vicevox.com';
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const { name: pieceName, version: pieceVersion } = manifest;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function request(target, method, body, headers, status) {
  const isForm = body instanceof FormData;
  const options = {
    method,
    headers: { ...headers, ...(body && !isForm && { 'content-type': 'application/json' }) },
    body: isForm ? body : body && JSON.stringify(body),
  };
  // A read survives a connection that breaks.
  const again = async (error) => {
    if (method !== 'GET') throw error;
    await pause(2000);
    return await fetch(target, options);
  };
  const response = await fetch(target, options).catch(again);
  const text = await response.text();
  assert.ok(status ? response.status === status : response.ok, `${method} ${target}: ${response.status} ${text.slice(0, 600)}`);
  return text ? JSON.parse(text) : undefined;
}
let token;
const call = (method, path, body, { status } = {}) =>
  request(`${url}/api/v1${path}`, method, body, token && { authorization: `Bearer ${token}` }, status);
const vicevox = (method, path, body) => request(vicevoxUrl + path, method, body, { authorization: `Bearer ${apiKey}` });

const workspace = (await vicevox('GET', '/v1/agency/workspaces')).find(({ name }) => name === workspaceName);
const { accounts } = await vicevox('GET', `/v1/workspaces/${workspace.id}/accounts`);
const account = accounts.find((a) => a.platform === 'sandbox' && a.handle === handle);
const countOwn = async () => {
  const [{ items }, { alerts }] = await Promise.all([
    vicevox('GET', `/v1/webhooks?workspace_id=${workspace.id}`),
    vicevox('GET', `/v1/workspaces/${workspace.id}/alerts`),
  ]);
  return [items.length, alerts.length];
};
const before = await countOwn();

const person = { email: 'sam@acme.com', password: 'Password1234!', firstName: 'Sam', lastName: 'Acme', trackEvents: false, newsLetter: false };
const signedUp = await call('POST', '/authentication/sign-up', person);
token = signedUp.token;
const projectId = signedUp.projectId ?? (await call('GET', '/projects')).data[0].id;

const form = new FormData();
const fields = { packageType: 'ARCHIVE', scope: 'PLATFORM', pieceName, pieceVersion };
for (const [key, value] of Object.entries(fields)) form.set(key, value);
form.set('pieceArchive', new Blob([readFileSync(archive)]), 'piece.tgz');
await call('POST', '/pieces', form);
const piece = await call('GET', `/pieces/${pieceName}?version=${pieceVersion}&projectId=${projectId}`);
assert.equal(piece.displayName, 'ViceVox');
assert.equal(Object.keys(piece.actions).length, 5);
console.log('ok: install');

const connection = (secret) => ({
  externalId: 'vicevox',
  displayName: 'ViceVox',
  pieceName,
  pieceVersion,
  projectId,
  type: 'SECRET_TEXT',
  value: { type: 'SECRET_TEXT', secret_text: secret },
});
const refused = await call('POST', '/app-connections', connection('btk1_no'), { status: 400 });
assert.match(JSON.stringify(refused), /key is not valid/);
await call('POST', '/app-connections', connection(apiKey));
console.log('ok: connection');

const auth = "{{connections['vicevox']}}";
const { options } = await call('POST', '/pieces/options', {
  projectId,
  pieceName,
  pieceVersion,
  actionOrTriggerName: 'create_post',
  propertyName: 'account_id',
  input: { auth },
});
assert.ok(options.options.some(({ value, label }) => value === account.id && label === `${handle} (sandbox)`));
console.log('ok: dropdown');

const lastUpdatedDate = new Date().toISOString();
const part = (type, name, about, key, input) => ({
  name,
  valid: true,
  displayName: name,
  lastUpdatedDate,
  type,
  ...(type === 'PIECE' && { skip: false }),
  settings: {
    ...about,
    [type === 'PIECE' ? 'actionName' : 'triggerName']: key,
    input,
    propertySettings: Object.fromEntries(Object.keys(input).map((k) => [k, { type: 'MANUAL' }])),
  },
});
const own = { pieceName, pieceVersion };
const action = (name, key, input) => part('PIECE', name, own, key, { auth, account_id: account.id, ...input });

async function publishFlow(displayName, trigger, steps) {
  const flow = await call('POST', '/flows', { displayName, projectId });
  const chain = steps.reduceRight((nextAction, step) => ({ ...step, ...(nextAction && { nextAction }) }), undefined);
  const change = (type, request) => call('POST', `/flows/${flow.id}`, { type, request });
  await change('IMPORT_FLOW', { displayName, trigger: { ...trigger, nextAction: chain }, schemaVersion: null, notes: null });
  await change('LOCK_AND_PUBLISH', { status: 'ENABLED' });
  for (let i = 0; i < 60; i++) {
    if ((await call('GET', `/flows/${flow.id}?projectId=${projectId}`)).status === 'ENABLED') return flow.id;
    await pause(500);
  }
  assert.fail(`the flow ${displayName} is not on`);
}

async function finishedRun(flowId, seconds = 90) {
  for (let i = 0; i < seconds; i++) {
    const { data } = await call('GET', `/flow-runs?projectId=${projectId}&flowId=${flowId}&limit=10`);
    const done = data.filter(({ status }) => !['RUNNING', 'QUEUED', 'PAUSED'].includes(status));
    if (done.length > 0) {
      const run = await call('GET', `/flow-runs/${done[0].id}`);
      assert.equal(run.status, 'SUCCEEDED', JSON.stringify(run).slice(0, 3000));
      return run;
    }
    await pause(1000);
  }
  assert.fail(`no run of flow ${flowId}`);
}

const id = randomUUID().slice(0, 8);
// A new Activepieces has no pieces until its first sync, so the test installs the one it needs.
const webhookPiece = '@activepieces/piece-webhook';
const { version: webhookVersion } = await request(`https://registry.npmjs.org/${webhookPiece}/latest`, 'GET');
const caught = { pieceName: webhookPiece, pieceVersion: webhookVersion };
const registry = new FormData();
for (const [key, value] of Object.entries({ packageType: 'REGISTRY', scope: 'PLATFORM', ...caught })) registry.set(key, value);
await call('POST', '/pieces', registry);
const writes = await publishFlow('Writes', part('PIECE_TRIGGER', 'trigger', caught, 'catch_webhook', { authType: 'none', authFields: {} }), [
  action('step_1', 'create_post', { text: `Flow ${id}`, media_urls: ['https://vicevox.com/icons/icon-512.png'], unique_key: id }),
  action('step_2', 'run_action', { type: 'search', parameters: { kind: 'posts', query: 'coffee', limit: 1 } }),
  action('step_3', 'reply', { target: "{{step_2['result']['items'][0]['url']}}", text: `Reply ${id}` }),
  action('step_4', 'send_message', { to: "{{step_2['result']['items'][0]['author_handle']}}", text: `Message ${id}` }),
  action('step_5', 'create_post', { text: `Flow ${id}`, media_urls: ['https://vicevox.com/icons/icon-512.png'], unique_key: id }),
]);
await request(`${url}/api/v1/webhooks/${writes}`, 'POST', { go: true });
const { steps } = await finishedRun(writes);
assert.match(steps.step_1.output.url, /^https:\/\/vicevox\.com\/sandbox\//);
assert.ok(steps.step_3.output.url && steps.step_4.output.status === 'succeeded');
assert.equal(steps.step_5.output.action_id, steps.step_1.output.action_id);
console.log('ok: each action ran in a flow, and the unique key posted once');

const social = await publishFlow(
  'Social event',
  part('PIECE_TRIGGER', 'trigger', own, 'new_social_event', { auth, workspace_id: workspace.id, account_ids: [account.id], kinds: ['reply', 'mention', 'message', 'like', 'follow'], interval: 10 }),
  [action('step_1', 'run_action', { type: 'read_profile', parameters: {} })],
);
assert.deepEqual(await countOwn(), before.map((n) => n + 1));
console.log('ok: the trigger makes its webhook and alert');
if (process.env.WAIT_FOR_EVENT) {
  const run = await finishedRun(social, 600);
  assert.equal(run.steps.trigger.output.account_id, account.id);
  console.log('ok: a social event starts the flow');
}
await call('POST', `/flows/${social}`, { type: 'CHANGE_STATUS', request: { status: 'DISABLED' } });
for (let i = 0; i < 40 && String(await countOwn()) !== String(before); i++) await pause(1000);
assert.deepEqual(await countOwn(), before);
console.log('ok: the trigger removes both');
