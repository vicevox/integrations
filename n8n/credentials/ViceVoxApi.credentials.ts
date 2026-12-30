import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class ViceVoxApi implements ICredentialType {
	name = 'viceVoxApi';

	displayName = 'ViceVox API';

	icon: Icon = { light: 'file:../icons/vicevox.svg', dark: 'file:../icons/vicevox.dark.svg' };

	documentationUrl = 'https://vicevox.com/docs/api-keys';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'btk1_...',
			description:
				'In ViceVox, open Developers and create an API key. Give it the scopes content_publish, content_read, content_write, inbox_read and integrations_manage.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey}}' } },
	};

	test: ICredentialTestRequest = {
		request: { baseURL: 'https://api.vicevox.com', url: '/v1/me' },
	};
}
