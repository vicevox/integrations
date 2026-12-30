import { randomUUID } from 'node:crypto';

import { createTrigger, Property, TriggerStrategy } from '@activepieces/pieces-framework';

import { vicevoxAuth } from '../common/auth';
import { get, post, remove } from '../common/client';
import { accountIds, workspaceId } from '../common/props';
import { isSignatureValid } from '../common/signature';

const STATE = 'vicevox_subscription';
const SEEN = 'vicevox_events';
const SEEN_KEPT = 200;

type State = { webhookId: string; alertId?: string; secret: string };
type Webhook = { id: string; updated_at: string };
type SocialEvent = Record<string, unknown> & { alert_id: string };
type Delivery = { id: string; type: string; createdAt: string; data: SocialEvent };

const SAMPLE = {
  event_id: '0199c7d8-1111-7000-8000-000000000001',
  alert_id: '0199e5f6-1111-7000-8000-000000000001',
  account_id: '0199a1b2-1111-7000-8000-000000000001',
  platform: 'instagram',
  kind: 'reply',
  actor: 'alice',
  actor_id: '1234567890',
  text: 'Do you ship to Norway?',
  url: 'https://www.instagram.com/p/abc/c/1/',
  occurred_at: '2026-10-13T19:58:00Z',
};

/** Removes what the trigger made. What a person already removed in ViceVox is no failure. */
async function unsubscribe(key: string, workspace: string, { alertId, webhookId }: State): Promise<void> {
  const [{ alerts }, { items }] = await Promise.all([
    get<{ alerts: { id: string }[] }>(key, `/v1/workspaces/${workspace}/alerts`),
    get<{ items: Webhook[] }>(key, '/v1/webhooks', { workspace_id: workspace }),
  ]);
  if (alertId && alerts.some(({ id }) => id === alertId)) await remove(key, `/v1/alerts/${alertId}`);
  const webhook = items.find(({ id }) => id === webhookId);
  if (webhook) {
    const query = { expected_updated_at: webhook.updated_at };
    await remove(key, `/v1/webhooks/${webhook.id}`, query, { 'Idempotency-Key': randomUUID() });
  }
}

export const newSocialEvent = createTrigger({
  auth: vicevoxAuth,
  name: 'new_social_event',
  displayName: 'New Social Event',
  description: 'Triggers on a new comment, mention, message, follower or like.',
  aiMetadata: {
    description:
      'Starts a flow when a watched social account gets a new comment, mention, message, quote, like, repost or follower. Gives the text, the author and the URL that Reply to Post or Comment needs.',
  },
  outputSchema: {
    fields: [
      { key: 'event_id', label: 'Event ID' },
      { key: 'account_id', label: 'Account ID' },
      { key: 'platform', label: 'Platform' },
      { key: 'kind', label: 'Event' },
      { key: 'actor', label: 'Author' },
      { key: 'text', label: 'Text' },
      { key: 'url', label: 'URL', format: 'url' },
      { key: 'occurred_at', label: 'Time', format: 'datetime' },
    ],
  },
  type: TriggerStrategy.WEBHOOK,
  props: {
    workspace_id: workspaceId,
    account_ids: accountIds,
    kinds: Property.StaticMultiSelectDropdown({
      displayName: 'Events',
      required: true,
      defaultValue: ['reply', 'mention', 'message'],
      options: {
        options: [
          { label: 'Reply or Comment', value: 'reply' },
          { label: 'Mention', value: 'mention' },
          { label: 'Message', value: 'message' },
          { label: 'Quote', value: 'quote' },
          { label: 'Follower', value: 'follow' },
          { label: 'Like', value: 'like' },
          { label: 'Repost', value: 'repost' },
        ],
      },
    }),
    interval: Property.StaticDropdown({
      displayName: 'Check Every',
      description: 'How often ViceVox checks each account. A shorter time uses more of the plan.',
      required: true,
      defaultValue: 30,
      options: {
        options: [
          { label: '10 minutes', value: 10 },
          { label: '30 minutes', value: 30 },
          { label: '1 hour', value: 60 },
          { label: '3 hours', value: 180 },
        ],
      },
    }),
  },
  sampleData: SAMPLE,
  async onEnable({ auth, propsValue, store, webhookUrl }) {
    const key = auth.secret_text;
    const workspace = propsValue.workspace_id;
    const { webhook, signing_secret: secret } = await post<{ webhook: Webhook; signing_secret: string }>(
      key,
      '/v1/webhooks',
      { name: 'Activepieces', url: webhookUrl, event_types: ['alert.triggered'], active: true, workspace_id: workspace },
      { 'Idempotency-Key': randomUUID() },
    );
    const state: State = { webhookId: webhook.id, secret };
    try {
      const alert = await post<{ id: string }>(key, `/v1/workspaces/${workspace}/alerts`, {
        account_ids: propsValue.account_ids,
        events: propsValue.kinds,
        interval_minutes: propsValue.interval,
        webhook: true,
      });
      await store.put(STATE, { ...state, alertId: alert.id });
    } catch (error) {
      await unsubscribe(key, workspace, state);
      throw error;
    }
  },
  async onDisable({ auth, propsValue, store }) {
    const state = await store.get<State>(STATE);
    if (state) await unsubscribe(auth.secret_text, propsValue.workspace_id, state);
    await store.delete(STATE);
    await store.delete(SEEN);
  },
  async run({ payload, store }) {
    const state = await store.get<State>(STATE);
    const header = payload.headers['x-vicevox-signature'];
    const raw = typeof payload.rawBody === 'string' ? payload.rawBody : String(payload.rawBody ?? '');
    if (!state || !isSignatureValid(raw, header, state.secret)) return [];

    const { id, type, data } = JSON.parse(raw) as Delivery;
    const seen = (await store.get<string[]>(SEEN)) ?? [];
    if (type !== 'alert.triggered' || data.alert_id !== state.alertId || seen.includes(id)) return [];
    await store.put(SEEN, [...seen, id].slice(-SEEN_KEPT));
    return [{ ...data, event_id: id }];
  },
  async test({ auth, propsValue }) {
    const { events } = await get<{ events: SocialEvent[] }>(
      auth.secret_text,
      `/v1/workspaces/${propsValue.workspace_id}/alert-events`,
      { limit: '3' },
    );
    return events.length > 0 ? events.map(({ id, ...event }) => ({ ...event, event_id: id })) : [SAMPLE];
  },
});
