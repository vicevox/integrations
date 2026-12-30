import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	IHookFunctions,
} from 'n8n-workflow';

import { request } from './api';

/** The workspaces that the key reaches. The API answers with a bare array. */
async function workspaces(this: ILoadOptionsFunctions | IHookFunctions): Promise<IDataObject[]> {
	return (await request.call(this, 'GET', '/v1/agency/workspaces')) as unknown as IDataObject[];
}

export async function getWorkspaces(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	return (await workspaces.call(this)).map(({ id, name }) => ({
		name: String(name),
		value: String(id),
	}));
}

/** The accounts of the chosen workspace, else of each workspace. */
export async function getAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const chosen = this.getCurrentNodeParameter('workspaceId') as string | undefined;
	const from = chosen ? [{ id: chosen, name: '' }] : await workspaces.call(this);
	const lists = await Promise.all(
		from.map(async ({ id, name }) => {
			const path = `/v1/workspaces/${encodeURIComponent(String(id))}/accounts`;
			const { accounts } = await request.call(this, 'GET', path);
			return (accounts as IDataObject[]).map((account) => ({
				name: `${account.handle ?? account.label} (${account.platform})`,
				value: String(account.id),
				description: from.length > 1 ? String(name) : undefined,
			}));
		}),
	);
	return lists.flat();
}
