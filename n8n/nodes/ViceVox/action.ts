import { NodeOperationError, sleep, type IDataObject, type IExecuteFunctions } from 'n8n-workflow';

import { request } from './api';

/** The longest `wait` that one request asks for. The API takes up to 120 seconds. */
const WAIT_SECONDS = 60;
const POLL_PAUSE_MS = 1000;
const FINISHED = ['succeeded', 'failed', 'canceled'];
/** The action goes on without this workflow: at its time, or after a person's answer. */
const PARKED = ['scheduled', 'needs_approval', 'needs_input'];

export interface Action extends IDataObject {
	id: string;
	type: string;
	status: string;
	result: IDataObject | null;
	error: { code: string; message: string } | null;
	challenge: IDataObject | null;
}

/** Runs one action on an account and waits until it ends, at most `maxSeconds`. */
export async function runAction(
	this: IExecuteFunctions,
	item: number,
	accountId: string,
	body: IDataObject,
	{ key, maxSeconds }: { key?: string; maxSeconds: number },
): Promise<Action> {
	const deadline = Date.now() + maxSeconds * 1000;
	const wait = () => Math.max(0, Math.min(WAIT_SECONDS, Math.ceil((deadline - Date.now()) / 1000)));

	const path = `/v1/accounts/${encodeURIComponent(accountId)}/actions`;
	let action = (await request.call(this, 'POST', path, {
		// The API answers at once for a later action, and refuses a wait.
		body: body.run_at ? body : { ...body, wait: wait() },
		headers: key ? { 'Idempotency-Key': key } : undefined,
		timeout: (WAIT_SECONDS + 30) * 1000,
	})) as Action;
	while (![...FINISHED, ...PARKED].includes(action.status) && Date.now() < deadline) {
		await sleep(POLL_PAUSE_MS);
		action = (await request.call(this, 'GET', `/v1/actions/${action.id}`, {
			qs: { wait: wait() },
			timeout: (WAIT_SECONDS + 30) * 1000,
		})) as Action;
	}
	if (action.status === 'failed' || action.status === 'canceled') {
		throw new NodeOperationError(
			this.getNode(),
			action.error?.message ?? `ViceVox ended the action as ${action.status}`,
			{
				itemIndex: item,
				description: `Error code: ${action.error?.code ?? action.status}. Action ID: ${action.id}`,
			},
		);
	}
	return action;
}

/**
 * The output items of an action. A read of a list gives one item for each entry. An action that has
 * not ended gives its status, so the workflow can go on with its ID.
 */
export function outputOf(action: Action): IDataObject | IDataObject[] {
	const about = { action_id: action.id, status: action.status };
	if (action.status !== 'succeeded') return { ...about, challenge: action.challenge };
	const { type, items, profile, insights, item, ...rest } = action.result ?? {};
	if (Array.isArray(items)) return items as IDataObject[];
	if (type === 'profile') return profile as IDataObject;
	if (type === 'insights') return insights as IDataObject;
	if (type === 'post') return { ...(item as IDataObject), replies_items: rest.replies ?? [] };
	return { ...about, ...rest };
}
