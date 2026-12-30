import {
	NodeConnectionTypes,
	type IDataObject,
	type IHookFunctions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';

import { getAccounts, getWorkspaces } from '../ViceVox/options';
import { isSignatureValid } from './signature';
import { exists, subscribe, unsubscribe, type Subscription } from './subscription';

const EVENTS_KEPT = 200;
const SOCIAL = { event: ['alert.triggered'] };

export class ViceVoxTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'ViceVox Trigger',
		name: 'viceVoxTrigger',
		icon: { light: 'file:../../icons/vicevox.svg', dark: 'file:../../icons/vicevox.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle:
			'={{ $parameter["event"] === "alert.triggered" ? $parameter["kinds"].join(", ") : $parameter["event"] }}',
		description: 'Starts the workflow on a new comment, mention, message or follower',
		defaults: { name: 'ViceVox Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'viceVoxApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'vicevox',
				rawBody: true,
			},
		],
		properties: [
			{
				displayName: 'Workspace Name or ID',
				name: 'workspaceId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getWorkspaces' },
				default: '',
				required: true,
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Trigger On',
				name: 'event',
				type: 'options',
				default: 'alert.triggered',
				options: [
					{
						name: 'Account Status Changed',
						value: 'account.status_changed',
						description: 'An account signed out, was blocked or works again',
					},
					{
						name: 'Action Finished',
						value: 'action.finished',
						description: 'A post, a reply or another action succeeded, failed or was canceled',
					},
					{
						name: 'Action Needs Approval',
						value: 'action.needs_approval',
						description: 'A write waits for a person to approve it',
					},
					{
						name: 'Action Needs Input',
						value: 'action.needs_input',
						description: 'A platform asks for a code or another step of the owner',
					},
					{
						name: 'Scheduled Post Deferred',
						value: 'content.publish_deferred',
						description: 'A post of the calendar waits for usage, a plan or a paused workspace',
					},
					{
						name: 'Social Event',
						value: 'alert.triggered',
						description: 'A new comment, mention, message, follower or post',
					},
				],
			},
			{
				displayName: 'Account Names or IDs',
				name: 'accountIds',
				type: 'multiOptions',
				typeOptions: { loadOptionsMethod: 'getAccounts', loadOptionsDependsOn: ['workspaceId'] },
				default: [],
				required: true,
				description:
					'The accounts to watch. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: { show: SOCIAL },
			},
			{
				displayName: 'Events',
				name: 'kinds',
				type: 'multiOptions',
				default: ['reply', 'mention', 'message'],
				required: true,
				description: 'Each chosen account must have each chosen event',
				options: [
					{ name: 'Follower', value: 'follow' },
					{ name: 'Like', value: 'like' },
					{ name: 'Mention', value: 'mention' },
					{ name: 'Message', value: 'message' },
					{ name: 'Post in the Feed', value: 'timeline_post' },
					{ name: 'Post of a Followed Account', value: 'following_post' },
					{ name: 'Quote', value: 'quote' },
					{ name: 'Reply or Comment', value: 'reply' },
					{ name: 'Repost', value: 'repost' },
				],
				displayOptions: { show: SOCIAL },
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				displayOptions: { show: SOCIAL },
				options: [
					{
						displayName: 'Check Every',
						name: 'interval',
						type: 'options',
						default: 30,
						description:
							'How often ViceVox checks each account. A shorter time uses more of the plan.',
						options: [
							{ name: '10 Minutes', value: 10 },
							{ name: '30 Minutes', value: 30 },
							{ name: '1 Hour', value: 60 },
							{ name: '3 Hours', value: 180 },
						],
					},
					{
						displayName: 'Only With Words',
						name: 'words',
						type: 'string',
						default: '',
						placeholder: 'e.g. refund, not working',
						description:
							'Only events whose text has one of these phrases, with commas between them',
					},
					{
						displayName: 'Skip With Words',
						name: 'exclude',
						type: 'string',
						default: '',
						placeholder: 'e.g. giveaway',
						description: 'No events whose text has one of these phrases, with commas between them',
					},
				],
			},
		],
	};

	methods = { loadOptions: { getAccounts, getWorkspaces } };

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				return await exists.call(this, memoryOf(this));
			},
			async create(this: IHookFunctions): Promise<boolean> {
				await subscribe.call(this, memoryOf(this));
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				await unsubscribe.call(this, memoryOf(this));
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const request = this.getRequestObject();
		const answer = (status: number, body: IDataObject): IWebhookResponseData => {
			this.getResponseObject().status(status).json(body);
			return { noWebhookResponse: true };
		};

		const own = memoryOf(this);
		if (!request.rawBody) await request.readRawBody();
		const signature = String(request.headers['x-vicevox-signature'] ?? '');
		if (!isSignatureValid(request.rawBody, signature, own.secret ?? '')) {
			return answer(401, { ok: false, error: 'The signature is not valid.' });
		}

		const event = this.getBodyData() as { id?: string; type?: string; data?: IDataObject };
		const isWanted =
			event.type === this.getNodeParameter('event') &&
			(!own.alertId || event.data?.alert_id === own.alertId);
		const seen = own.events ?? [];
		if (!isWanted || !event.id || seen.includes(event.id)) return answer(200, { ok: true });
		own.events = [...seen, event.id].slice(-EVENTS_KEPT);

		const { id, type, data, ...rest } = event;
		return {
			...answer(200, { ok: true }),
			workflowData: [
				this.helpers.returnJsonArray({ ...data, ...rest, event_id: id, event_type: type }),
			],
		};
	}
}

const memoryOf = (context: IHookFunctions | IWebhookFunctions): Subscription =>
	context.getWorkflowStaticData('node') as Subscription;
