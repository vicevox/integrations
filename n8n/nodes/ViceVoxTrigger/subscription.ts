import { randomUUID } from 'crypto';
import {
	NodeApiError,
	NodeOperationError,
	type IDataObject,
	type IHookFunctions,
	type JsonObject,
} from 'n8n-workflow';

import { request } from '../ViceVox/api';

/** What the trigger made in ViceVox for one workflow. n8n keeps it with the workflow. */
export interface Subscription {
	webhookId?: string;
	alertId?: string;
	secret?: string;
	url?: string;
	/** The newest events, so that a delivery that comes twice starts the workflow once. */
	events?: string[];
}

const SOCIAL = 'alert.triggered';
const NAME_LENGTH = 80;

async function webhooks(context: IHookFunctions): Promise<IDataObject[]> {
	try {
		const { items } = await request.call(context, 'GET', '/v1/webhooks', {
			qs: { workspace_id: context.getNodeParameter('workspaceId') as string },
		});
		return items as IDataObject[];
	} catch (error) {
		if ((error as NodeApiError).httpCode !== '403') {
			throw new NodeApiError(context.getNode(), error as JsonObject);
		}
		throw new NodeOperationError(context.getNode(), 'This API key cannot make a webhook', {
			description:
				'The trigger needs an API key with the scopes integrations_manage and inbox_read that is not limited to workspaces. Make one in ViceVox under Developers.',
		});
	}
}

/** Whether the webhook, and the alert of a social event, are still there for this URL. */
export async function exists(this: IHookFunctions, own: Subscription): Promise<boolean> {
	if (!own.webhookId || own.url !== this.getNodeWebhookUrl('default')) return false;
	const found = (await webhooks(this)).find(({ id }) => id === own.webhookId);
	if (!found?.active) return false;
	if (!own.alertId) return this.getNodeParameter('event') !== SOCIAL;
	const { alerts } = await request.call(this, 'GET', alertsPath(this));
	return (alerts as IDataObject[]).some(({ id }) => id === own.alertId);
}

export async function subscribe(this: IHookFunctions, own: Subscription): Promise<void> {
	await unsubscribe.call(this, own);
	await webhooks(this); // Says what is wrong with the key before the trigger makes anything.
	const event = this.getNodeParameter('event') as string;
	const url = this.getNodeWebhookUrl('default') as string;
	const { webhook, signing_secret: secret } = await request.call(this, 'POST', '/v1/webhooks', {
		headers: { 'Idempotency-Key': randomUUID() },
		body: {
			name: `n8n: ${this.getWorkflow().name ?? this.getWorkflow().id}`.slice(0, NAME_LENGTH),
			url,
			event_types: [event],
			active: true,
			workspace_id: this.getNodeParameter('workspaceId') as string,
		},
	});
	Object.assign(own, { webhookId: (webhook as IDataObject).id, secret, url, events: [] });
	if (event !== SOCIAL) return;
	try {
		own.alertId = (await request.call(this, 'POST', alertsPath(this), { body: alertOf(this) }))
			.id as string;
	} catch (error) {
		await unsubscribe.call(this, own);
		throw new NodeApiError(this.getNode(), error as JsonObject);
	}
}

/** Removes what the trigger made. What a person already removed in ViceVox is no failure. */
export async function unsubscribe(this: IHookFunctions, own: Subscription): Promise<void> {
	if (own.alertId) {
		const { alerts } = await request.call(this, 'GET', alertsPath(this));
		if ((alerts as IDataObject[]).some(({ id }) => id === own.alertId)) {
			await request.call(this, 'DELETE', `/v1/alerts/${own.alertId}`);
		}
		delete own.alertId;
	}
	if (own.webhookId) {
		const found = (await webhooks(this)).find(({ id }) => id === own.webhookId);
		if (found) {
			await request.call(this, 'DELETE', `/v1/webhooks/${own.webhookId}`, {
				headers: { 'Idempotency-Key': randomUUID() },
				qs: { expected_updated_at: found.updated_at },
			});
		}
		delete own.webhookId;
	}
	delete own.secret;
	delete own.url;
}

const alertsPath = (context: IHookFunctions): string =>
	`/v1/workspaces/${encodeURIComponent(context.getNodeParameter('workspaceId') as string)}/alerts`;

function alertOf(context: IHookFunctions): IDataObject {
	const options = context.getNodeParameter('options', {}) as {
		exclude?: string;
		interval?: number;
		words?: string;
	};
	const words = phrases(options.words);
	const exclude = phrases(options.exclude);
	return {
		account_ids: context.getNodeParameter('accountIds') as string[],
		events: context.getNodeParameter('kinds') as string[],
		webhook: true,
		interval_minutes: options.interval ?? 30,
		...(words.length + exclude.length > 0 ? { match: { words, exclude } } : {}),
	};
}

const phrases = (value = ''): string[] =>
	value
		.split(',')
		.map((phrase) => phrase.trim())
		.filter(Boolean);
