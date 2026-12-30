import {
	NodeConnectionTypes,
	NodeOperationError,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';

import { fields } from './fields';
import { operationOf } from './operations';
import { getAccounts, getWorkspaces } from './options';

export class ViceVox implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'ViceVox',
		name: 'viceVox',
		icon: { light: 'file:../../icons/vicevox.svg', dark: 'file:../../icons/vicevox.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{ $parameter["operation"] + ": " + $parameter["resource"] }}',
		description:
			'Post, reply, send messages and read on 43 social platforms from your own accounts',
		defaults: { name: 'ViceVox' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'viceVoxApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Action', value: 'action', description: 'Any action type of the ViceVox API' },
					{ name: 'Media', value: 'media' },
					{ name: 'Message', value: 'message' },
					{ name: 'Notification', value: 'notification' },
					{ name: 'Person', value: 'person' },
					{ name: 'Post', value: 'post' },
				],
				default: 'post',
			},
			...fields,
		],
	};

	methods = { loadOptions: { getAccounts, getWorkspaces } };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;
		const run = operationOf(resource, operation);

		const output: INodeExecutionData[] = [];
		for (let item = 0; item < this.getInputData().length; item++) {
			try {
				const result = this.helpers.returnJsonArray(await run.call(this, item));
				output.push(...this.helpers.constructExecutionMetaData(result, { itemData: { item } }));
			} catch (error) {
				if (!this.continueOnFail()) {
					throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: item });
				}
				output.push({ json: { error: (error as Error).message }, pairedItem: { item } });
			}
		}
		return [output];
	}
}
