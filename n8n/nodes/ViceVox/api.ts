import {
	NodeApiError,
	type IDataObject,
	type IExecuteFunctions,
	type IHookFunctions,
	type IHttpRequestMethods,
	type ILoadOptionsFunctions,
	type JsonObject,
} from 'n8n-workflow';

const BASE_URL = 'https://api.vicevox.com';

export type Context = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions;

interface RequestParts {
	body?: IDataObject;
	qs?: IDataObject;
	headers?: IDataObject;
	/** The longest time that the API may hold the request, in milliseconds. */
	timeout?: number;
}

export async function request(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	{ body, qs, headers, timeout }: RequestParts = {},
): Promise<IDataObject> {
	try {
		return (await this.helpers.httpRequestWithAuthentication.call(this, 'viceVoxApi', {
			method,
			url: `${BASE_URL}${path}`,
			json: true,
			body,
			qs,
			headers,
			timeout,
		})) as IDataObject;
	} catch (error) {
		const failure = new NodeApiError(this.getNode(), error as JsonObject);
		const refused = refusal(error);
		if (refused) {
			// Set here, because n8n ignores the options for an error that it wrapped before.
			failure.message = refused.detail;
			failure.description = `Error code: ${refused.code}`;
		}
		throw failure;
	}
}

/** The API's own words for a refusal: `{ code, detail }` of its problem document. */
export function refusal(error: unknown): { code: string; detail: string } | undefined {
	const { response, context } = error as {
		response?: { data?: unknown };
		context?: { data?: unknown };
	};
	const data = (response?.data ?? context?.data) as
		| { code?: unknown; detail?: unknown; title?: unknown }
		| undefined;
	const detail = data?.detail ?? data?.title;
	if (typeof detail !== 'string' || !detail) return undefined;
	return { code: typeof data?.code === 'string' ? data.code : 'unknown', detail };
}
