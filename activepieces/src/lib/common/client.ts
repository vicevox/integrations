import { HttpError, httpClient, HttpMethod, type QueryParams } from '@activepieces/pieces-common';

export const API_URL = 'https://api.vicevox.com';

/** The longest `wait` that one request asks for, in seconds. The API takes up to 120. */
const WAIT_SECONDS = 45;
const MAX_WAIT_MS = 180_000;
const POLL_PAUSE_MS = 1000;
const OPEN = ['queued', 'running'];

type Request = {
  method: HttpMethod;
  path: string;
  query?: QueryParams;
  body?: object;
  headers?: Record<string, string>;
};

/** Fails with the API's own words, for example the limit that a post would pass. */
export async function send<T>(key: string, { path, query, body, headers, method }: Request): Promise<T> {
  try {
    const response = await httpClient.sendRequest<T>({
      method,
      url: `${API_URL}${path}`,
      queryParams: query,
      body,
      headers: { ...headers, Authorization: `Bearer ${key.trim()}` },
    });
    return response.body;
  } catch (error) {
    if (error instanceof HttpError) throw new Error(explain(error));
    throw error;
  }
}

function explain({ response: { status, body } }: HttpError): string {
  if (status === 401) return 'The API key is not valid. Make a new key in ViceVox under Developers and connect again.';
  const problem = typeof body === 'object' && body !== null ? (body as { detail?: unknown; title?: unknown }) : {};
  const detail = problem.detail ?? problem.title;
  if (typeof detail === 'string' && detail) return detail;
  return `ViceVox did not answer correctly (status ${status}). Try again later.`;
}

export const get = <T>(key: string, path: string, query?: QueryParams): Promise<T> =>
  send<T>(key, { method: HttpMethod.GET, path, query });

export const post = <T>(key: string, path: string, body: object, headers?: Record<string, string>): Promise<T> =>
  send<T>(key, { method: HttpMethod.POST, path, body, headers });

export const remove = (key: string, path: string, query?: QueryParams, headers?: Record<string, string>) =>
  send<unknown>(key, { method: HttpMethod.DELETE, path, query, headers });

export type Action = {
  id: string;
  type: string;
  status: string;
  result: Record<string, unknown> | null;
  error: { code: string; message: string } | null;
  challenge: Record<string, unknown> | null;
};

/** Runs one action on an account and waits until it ends, at most 3 minutes. */
export async function runAction(
  key: string,
  accountId: string,
  type: string,
  fields: Record<string, unknown>,
  uniqueKey?: string,
): Promise<Action> {
  const filled = Object.entries(fields).filter(
    ([, value]) => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0),
  );
  const body: Record<string, unknown> = { ...Object.fromEntries(filled), type };
  // The API answers at once for a later action, and refuses a wait.
  if (!body['run_at']) body['wait'] = WAIT_SECONDS;
  const headers = uniqueKey ? { 'Idempotency-Key': uniqueKey } : undefined;

  const deadline = Date.now() + MAX_WAIT_MS;
  let action = await post<Action>(key, `/v1/accounts/${accountId}/actions`, body, headers);
  while (OPEN.includes(action.status) && Date.now() < deadline) {
    await pause();
    action = await get<Action>(key, `/v1/actions/${action.id}`, { wait: String(WAIT_SECONDS) });
  }
  if (action.status === 'failed' || action.status === 'canceled') {
    throw new Error(action.error ? `${action.error.message} (${action.error.code})` : `The action was ${action.status}.`);
  }
  return action;
}

export const pause = () => new Promise((resolve) => setTimeout(resolve, POLL_PAUSE_MS));

/** What a flow needs of a write: its state and the URL of what the account wrote. */
export const written = ({ id, status, result, challenge }: Action) => ({
  action_id: id,
  status,
  url: (result?.['url'] as string | undefined) ?? null,
  ...(challenge && { challenge }),
});
