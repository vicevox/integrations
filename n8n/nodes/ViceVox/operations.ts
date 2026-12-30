import { NodeOperationError, type IDataObject, type IExecuteFunctions } from 'n8n-workflow';

import { outputOf, runAction } from './action';
import { request } from './api';
import { idempotencyKey } from './idempotency';
import { importUrl, uploadBinary } from './media';

/** Runs one operation for one input item. An array becomes one output item for each entry. */
export type Operation = (
	this: IExecuteFunctions,
	item: number,
) => Promise<IDataObject | IDataObject[]>;

interface Options {
	allowDuplicate?: boolean;
	idempotencyKey?: string;
	maxWait?: number;
	runAt?: string;
}

const DEFAULT_MAX_WAIT = 180;

/** An operation that is one action of the API: its type and the node fields that it sends. */
interface ActionSpec {
	type: string;
	fields?: string[];
	fixed?: IDataObject;
	media?: true;
	write?: true;
}

const TARGET: Partial<ActionSpec> = { fields: ['target'], write: true };

const ACTIONS: Record<string, Record<string, ActionSpec>> = {
	message: {
		getConversation: { type: 'read_conversation', fields: ['conversation', 'limit'] },
		getConversations: { type: 'list_conversations', fields: ['limit'] },
		send: { type: 'send_message', fields: ['to', 'text'], media: true, write: true },
	},
	notification: { getAll: { type: 'read_notifications', fields: ['limit'] } },
	person: {
		follow: { type: 'follow', fields: ['user'], write: true },
		getFollowers: { type: 'list_followers', fields: ['user', 'limit'] },
		getFollowing: { type: 'list_following', fields: ['user', 'limit'] },
		getProfile: { type: 'read_profile', fields: ['user'] },
		unfollow: { type: 'unfollow', fields: ['user'], write: true },
	},
	post: {
		bookmark: { type: 'bookmark', ...TARGET },
		create: { type: 'post', fields: ['text'], media: true, write: true },
		delete: { type: 'delete_post', ...TARGET },
		get: { type: 'read_post', fields: ['target'] },
		getFeed: { type: 'read_feed', fields: ['feed', 'limit'] },
		like: { type: 'like', ...TARGET },
		quote: { type: 'quote', fields: ['target', 'text'], media: true, write: true },
		reply: { type: 'reply', fields: ['target', 'text'], media: true, write: true },
		repost: { type: 'repost', ...TARGET },
		search: { type: 'search', fields: ['query', 'limit'], fixed: { kind: 'posts' } },
	},
};

export function operationOf(resource: string, operation: string): Operation {
	const own = OTHERS[resource]?.[operation];
	if (own) return own;
	const spec = ACTIONS[resource][operation];
	return async function (item) {
		return await start.call(this, item, await bodyOf.call(this, item, spec));
	};
}

const OTHERS: Record<string, Record<string, Operation>> = {
	account: {
		async get(item) {
			return await request.call(this, 'GET', `/v1/accounts/${idOf(this, 'accountId', item)}`);
		},
		async getAll(item) {
			const path = `/v1/workspaces/${idOf(this, 'workspaceId', item)}/accounts`;
			return (await request.call(this, 'GET', path)).accounts as IDataObject[];
		},
	},
	action: {
		async get(item) {
			return await request.call(this, 'GET', `/v1/actions/${idOf(this, 'actionId', item)}`);
		},
		async run(item) {
			const type = String(this.getNodeParameter('actionType', item)).trim();
			return await start.call(this, item, { ...jsonOf.call(this, item, 'parameters'), type });
		},
	},
	media: {
		async import(item) {
			const url = String(this.getNodeParameter('url', item)).trim();
			const id = await importUrl.call(this, item, workspaceOf(this, item), url, altOf(this, item));
			return { id };
		},
		async upload(item) {
			const field = this.getNodeParameter('binaryField', item) as string;
			const workspace = workspaceOf(this, item);
			return { id: await uploadBinary.call(this, item, workspace, field, altOf(this, item)) };
		},
	},
};

async function start(
	this: IExecuteFunctions,
	item: number,
	body: IDataObject,
): Promise<IDataObject | IDataObject[]> {
	const options = this.getNodeParameter('options', item, {}) as Options;
	const full: IDataObject = {
		...body,
		...(options.allowDuplicate ? { allow_duplicate: true } : {}),
		...(options.runAt ? { run_at: toInstant(this, options.runAt) } : {}),
	};
	const accountId = String(this.getNodeParameter('accountId', item)).trim();
	const action = await runAction.call(this, item, accountId, full, {
		key: options.idempotencyKey || idempotencyKey(this, item, full),
		maxSeconds: options.maxWait ?? DEFAULT_MAX_WAIT,
	});
	return outputOf(action);
}

async function bodyOf(
	this: IExecuteFunctions,
	item: number,
	{ type, fields = [], fixed, media }: ActionSpec,
): Promise<IDataObject> {
	const body: IDataObject = { type, ...fixed };
	for (const field of fields) {
		const value = this.getNodeParameter(field, item, '') as string | number;
		if (value !== '') body[field] = value;
	}
	if (type === 'post') Object.assign(body, postFieldsOf.call(this, item));
	if (media) {
		const ids = await mediaOf.call(this, item);
		if (ids.length > 0) body.media = ids;
	}
	return body;
}

/** The optional fields of a post. An empty one is left out. */
function postFieldsOf(this: IExecuteFunctions, item: number): IDataObject {
	const { tags, thread, ...rest } = this.getNodeParameter('postFields', item, {}) as IDataObject;
	const texts = ((thread ?? []) as string[]).filter((text) => text.trim());
	const names = listOf(tags, /,/);
	return {
		...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== '')),
		...(names.length > 0 ? { tags: names } : {}),
		...(texts.length > 0 ? { thread: texts } : {}),
	};
}

/** Puts the media of an item in the library of the account's workspace, and answers with the IDs. */
async function mediaOf(this: IExecuteFunctions, item: number): Promise<string[]> {
	const from = this.getNodeParameter('mediaFrom', item, 'none') as string;
	if (from === 'none') return [];
	if (from === 'id') return listOf(this.getNodeParameter('mediaIds', item), /[\s,]/);

	const account = await request.call(this, 'GET', `/v1/accounts/${idOf(this, 'accountId', item)}`);
	const workspace = account.workspace_id as string;
	const ids: string[] = [];
	if (from === 'binary') {
		for (const field of listOf(this.getNodeParameter('mediaBinary', item), /,/)) {
			ids.push(await uploadBinary.call(this, item, workspace, field));
		}
	} else {
		for (const url of listOf(this.getNodeParameter('mediaUrls', item), /[\s,]/)) {
			ids.push(await importUrl.call(this, item, workspace, url));
		}
	}
	return ids;
}

const listOf = (value: unknown, separator: RegExp): string[] =>
	String(value ?? '')
		.split(separator)
		.map((part) => part.trim())
		.filter(Boolean);

/** The path segment of an ID field. */
const idOf = (context: IExecuteFunctions, field: string, item: number): string =>
	encodeURIComponent(String(context.getNodeParameter(field, item)).trim());

const workspaceOf = (context: IExecuteFunctions, item: number): string =>
	String(context.getNodeParameter('workspaceId', item)).trim();

const altOf = (context: IExecuteFunctions, item: number): string | undefined =>
	(context.getNodeParameter('altText', item, '') as string) || undefined;

function jsonOf(this: IExecuteFunctions, item: number, field: string): IDataObject {
	const value = this.getNodeParameter(field, item, {}) as string | IDataObject;
	let parsed: unknown = value;
	if (typeof value === 'string') {
		try {
			parsed = JSON.parse(value.trim() || '{}');
		} catch {
			parsed = undefined;
		}
	}
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		throw new NodeOperationError(this.getNode(), 'Parameters must be a JSON object', {
			itemIndex: item,
			description: 'For example {"bio": "Coffee roaster in Oslo"}',
		});
	}
	return parsed as IDataObject;
}

/** A time without a zone is in the time zone of the workflow, as in other nodes. */
function toInstant(context: IExecuteFunctions, value: string): string {
	const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
	if (hasZone) return new Date(value).toISOString();
	const zone = context.getTimezone();
	const asUtc = new Date(`${value.replace(' ', 'T')}Z`);
	const shown = new Date(asUtc.toLocaleString('en-US', { timeZone: zone }));
	const utc = new Date(asUtc.toLocaleString('en-US', { timeZone: 'UTC' }));
	return new Date(asUtc.getTime() + (utc.getTime() - shown.getTime())).toISOString();
}
